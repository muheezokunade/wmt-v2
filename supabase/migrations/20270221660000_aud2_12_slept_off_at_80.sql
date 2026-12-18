-- AUD2-12 (re-audit 18 Dec, new risk 4; Muheez's decision, 18 Dec: "80% clears").
-- A day reopened by I slept off that reaches exactly the Space's standard (80% for WMT, 4 of 5) now clears what it
-- owes, as 81% already did: its note and donation are voided and a bail-out for it comes back as a refund row
-- (private.settle). Below the standard nothing changes: the items stay owed, and unticking below it makes what was
-- cleared owed again. Only D-21b's early return in sync_miss_items goes; the function is otherwise as
-- 20270221456000 left it. Nothing else reads the "above" rule.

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
    -- AUD2-12 (Muheez, 18 Dec: "80% clears"): a day that counts clears what it owes, a day reopened by
    -- I slept off included, from the Space's standard up (80% for WMT): D-21b's "only above it" is gone.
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

  if exists (select 1 from public.slept_off_uses where space_id = p_space and user_id = p_user and day = p_day) then
    -- D-21b: still missed after the voucher: what the day asked stays as it is. If ticking had taken
    -- the day above the standard and back down (review, Claude 4), what that voided is owed again,
    -- as it stood: a handed-in note waits for review again, and a refunded bail-out is open to pay again.
    update public.miss_items
       set status = case when bailed_at is null and submitted_at is not null then 'submitted' else 'open' end::public.miss_item_status,
           voided_at = null, bailed_at = null
     where space_id = p_space and member_id = p_user and day = p_day and status = 'void';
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
