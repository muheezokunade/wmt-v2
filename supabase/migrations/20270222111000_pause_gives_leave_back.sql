-- M-57 (UX audit, 22 Dec): a leave day booked for a day that a pause then covers was simply lost. A pause already
-- makes the day count for nothing, so the leave day is given back when the pause is booked, and can't be booked inside one.
-- Cancelling the pause books it again (Reviewer, #732), so a day nobody mentioned can't become a missed one.
-- Triggers, so every way of making or cancelling a pause (a member's request, an admin's own) follows the same rule.

-- The pause that gave the leave day back. Empty on a leave day the member cancelled, which never comes back.
alter table public.leave_days add column given_back_by uuid references public.pauses (id) on delete set null;
create index leave_days_given_back_by on public.leave_days (given_back_by) where given_back_by is not null;

create function private.pause_gives_leave_back()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.leave_days
     set status = 'cancelled', cancelled_at = now(), given_back_by = new.id
   where space_id = new.space_id and user_id = new.user_id and status = 'booked'
     and day between new.start_day and new.end_day
     and day > private.member_date(new.space_id, new.user_id);   -- a leave day already taken stays taken
  return null;
end;
$$;
revoke execute on function private.pause_gives_leave_back() from public, anon, authenticated;
create trigger pauses_give_leave_back after insert on public.pauses
  for each row when (new.cancelled_at is null) execute function private.pause_gives_leave_back();

create function private.pause_cancelled_leave_returns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.leave_days;
begin
  if not exists (select 1 from public.memberships
                  where space_id = new.space_id and user_id = new.user_id and status = 'active') then
    return null;
  end if;
  -- The same lock as book_leave, so the allowance can't be used twice at the same moment.
  perform pg_advisory_xact_lock(hashtextextended('wmt.leave:' || new.space_id || ':' || new.user_id, 0));
  for l in select * from public.leave_days
            where given_back_by = new.id and status = 'cancelled' and day >= private.member_date(new.space_id, new.user_id)
            order by day for update
  loop
    -- Nothing to do for a day that already doesn't count, or that they have booked again since.
    continue when exists (select 1 from public.free_days where space_id = l.space_id and day = l.day)
      or exists (select 1 from public.leave_days where space_id = l.space_id and user_id = l.user_id and day = l.day and status = 'booked')
      or exists (select 1 from public.pauses where space_id = l.space_id and user_id = l.user_id and cancelled_at is null
                   and l.day between start_day and end_day);
    if private.leave_left(l.space_id, l.user_id, date_trunc('month', l.day)::date) >= 1 then
      update public.leave_days set status = 'booked', cancelled_at = null, given_back_by = null where id = l.id;
    else
      perform private.queue_notification(l.space_id, l.user_id, 'system', to_char(l.day, 'FMDy FMDD FMMon') || ' counts again',
        'You cancelled your pause, and your leave for that day couldn''t be booked again: no leave days are left that month.',
        '/you/grace', 'leave-not-returned:' || l.id);
    end if;
  end loop;
  return null;
end;
$$;
revoke execute on function private.pause_cancelled_leave_returns() from public, anon, authenticated;
create trigger pauses_cancelled_leave_returns after update of cancelled_at on public.pauses
  for each row when (old.cancelled_at is null and new.cancelled_at is not null) execute function private.pause_cancelled_leave_returns();

create function private.leave_outside_pause()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.pauses
              where space_id = new.space_id and user_id = new.user_id and cancelled_at is null
                and new.day between start_day and end_day) then
    raise exception 'paused_day' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function private.leave_outside_pause() from public, anon, authenticated;
create trigger leave_outside_pause before insert on public.leave_days
  for each row when (new.status = 'booked') execute function private.leave_outside_pause();

-- Leave already booked inside a pause that's still to come is given back too, and returns if that pause is cancelled.
update public.leave_days l
   set status = 'cancelled', cancelled_at = now(), given_back_by = p.id
  from public.pauses p
 where p.space_id = l.space_id and p.user_id = l.user_id and p.cancelled_at is null
   and l.status = 'booked' and l.day between p.start_day and p.end_day
   and l.day > private.member_date(l.space_id, l.user_id);
