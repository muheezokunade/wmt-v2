-- M-57 (UX audit, 22 Dec): a leave day booked for a day that a pause then covers was simply lost. A pause already
-- makes the day count for nothing, so the leave day is given back when the pause is booked, and can't be booked inside one.
-- Triggers, so every way of making a pause (a member's request, an admin's own) follows the same rule.

create function private.pause_gives_leave_back()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.leave_days
     set status = 'cancelled', cancelled_at = now()
   where space_id = new.space_id and user_id = new.user_id and status = 'booked'
     and day between new.start_day and new.end_day
     and day > private.member_date(new.space_id, new.user_id);   -- a leave day already taken stays taken
  return null;
end;
$$;
revoke execute on function private.pause_gives_leave_back() from public, anon, authenticated;
create trigger pauses_give_leave_back after insert on public.pauses
  for each row when (new.cancelled_at is null) execute function private.pause_gives_leave_back();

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

-- Leave already booked inside a pause that's still to come is given back too.
update public.leave_days l
   set status = 'cancelled', cancelled_at = now()
  from public.pauses p
 where p.space_id = l.space_id and p.user_id = l.user_id and p.cancelled_at is null
   and l.status = 'booked' and l.day between p.start_day and p.end_day
   and l.day > private.member_date(l.space_id, l.user_id);
