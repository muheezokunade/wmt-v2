-- D-05 follow-up (DEC-24): a buddy who is paused the morning the note is due owes no buddy note,
-- the same as a buddy on leave. sync_miss_items was written before pauses existed (D-06); this is
-- the 3 Dec function with that one extra condition. Items already open are left as they are.

create or replace function private.sync_miss_items(p_space uuid, p_user uuid, p_day date, p_missed boolean, p_buddy uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.space_settings;
  v_tz text := private.member_time_zone(p_space, p_user);
  v_notes_due timestamptz;
  v_item record;
begin
  if not p_missed then
    for v_item in
      update public.miss_items set status = 'void', voided_at = now()
       where space_id = p_space and member_id = p_user and day = p_day and status in ('open', 'submitted', 'bailed_out')
      returning id, owner_id, bailed_at
    loop
      if v_item.bailed_at is not null then
        perform private.settle('coin_ledger', p_space, v_item.owner_id, 'bail:' || v_item.id, 0, 'Bail-out refunded: the day counted', p_day);
      end if;
    end loop;
    return;
  end if;

  select * into s from public.space_settings where space_id = p_space;
  v_notes_due := ((p_day + 1) + coalesce(s.miss_notes_due_time, time '09:00')) at time zone v_tz;

  if coalesce(s.miss_reflection_note, true) then
    insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, min_seconds)
    values (p_space, p_user, p_user, p_day, 'reflection_note', v_notes_due, coalesce(s.reflection_note_min_seconds, 300))
    on conflict (space_id, member_id, day, kind) do update
      set status = 'open', voided_at = null, submitted_at = null, bailed_at = null, confirmed_at = null,
          confirmed_by = null, file_id = null, note = null
      where miss_items.status = 'void';
  end if;

  if coalesce(s.miss_buddy_note, true) and p_buddy is not null
     and not exists (select 1 from public.leave_days where space_id = p_space and user_id = p_buddy
                      and day = p_day + 1 and status = 'booked')
     and not exists (select 1 from public.pauses where space_id = p_space and user_id = p_buddy   -- DEC-24
                      and cancelled_at is null and p_day + 1 between start_day and end_day) then
    insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, min_seconds)
    values (p_space, p_buddy, p_user, p_day, 'buddy_note', v_notes_due, coalesce(s.buddy_note_min_seconds, 120))
    on conflict (space_id, member_id, day, kind) do update
      set status = 'open', voided_at = null, submitted_at = null, bailed_at = null, confirmed_at = null,
          confirmed_by = null, file_id = null, note = null
      where miss_items.status = 'void';
  end if;

  if s.miss_pledge_kobo is not null then
    insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, amount_kobo)
    values (p_space, p_user, p_user, p_day, 'donation',
            private.lock_at(p_space, p_user, p_day) + make_interval(hours => coalesce(s.miss_pledge_due_hours, 72)),
            s.miss_pledge_kobo)
    on conflict (space_id, member_id, day, kind) do update
      set status = 'open', voided_at = null, submitted_at = null, bailed_at = null, confirmed_at = null,
          confirmed_by = null, file_id = null, note = null
      where miss_items.status = 'void';
  end if;
end;
$$;
