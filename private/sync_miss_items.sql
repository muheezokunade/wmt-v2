-- private.sync_miss_items(p_space uuid, p_user uuid, p_day date, p_missed boolean, p_buddy uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261211090000_missed_days.sql
--   20270221093000_paused_buddy_note.sql
--   20270221440000_d21_slept_off.sql
--   20270221456000_d21b_slept_off_above_80.sql
--   20270222165000_clear_missed_items.sql
--   20270222166000_deactivate_member.sql
--   20270222167000_rules_first.sql

CREATE OR REPLACE FUNCTION private.sync_miss_items(p_space uuid, p_user uuid, p_day date, p_missed boolean, p_buddy uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.space_settings;
  v_tz text := private.member_time_zone(p_space, p_user);
  v_notes_due timestamptz;
  v_item record;
begin
  if not p_missed then
    -- D-21b: a day reopened by I slept off clears what it owes only above the Space's standard
    -- (more than 80% for WMT). At the standard exactly, it still counts as met but its items stay owed.
    if exists (select 1 from public.slept_off_uses where space_id = p_space and user_id = p_user and day = p_day)
       and exists (select 1 from public.day_results r
                    left join public.space_settings ss on ss.space_id = r.space_id
                   where r.space_id = p_space and r.user_id = p_user and r.day = p_day and r.status = 'met'
                     and r.tasks_done * 100 <= coalesce(ss.daily_standard_pct, 80) * r.tasks_total) then
      return;
    end if;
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
     where space_id = p_space and member_id = p_user and day = p_day and status = 'void' and cleared_at is null;  -- CLEAR-OWED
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
      where miss_items.status = 'void' and miss_items.cleared_at is null;  -- CLEAR-OWED
  end if;

  if coalesce(s.miss_buddy_note, true) and p_buddy is not null
     and private.counts_on(p_space, p_buddy, p_day + 1)      -- RULES-FIRST
     and not exists (select 1 from public.memberships ms where ms.space_id = p_space and ms.user_id = p_buddy and ms.status = 'deactivated')
     and not exists (select 1 from public.leave_days where space_id = p_space and user_id = p_buddy
                      and day = p_day + 1 and status = 'booked')
     and not exists (select 1 from public.pauses where space_id = p_space and user_id = p_buddy   -- DEC-24
                      and cancelled_at is null and p_day + 1 between start_day and end_day) then
    insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, min_seconds)
    values (p_space, p_buddy, p_user, p_day, 'buddy_note', v_notes_due, coalesce(s.buddy_note_min_seconds, 120))
    on conflict (space_id, member_id, day, kind) do update
      set status = 'open', voided_at = null, submitted_at = null, bailed_at = null, confirmed_at = null,
          confirmed_by = null, file_id = null, note = null
      where miss_items.status = 'void' and miss_items.cleared_at is null;  -- CLEAR-OWED
  end if;

  if s.miss_pledge_kobo is not null then
    insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, amount_kobo)
    values (p_space, p_user, p_user, p_day, 'donation',
            private.lock_at(p_space, p_user, p_day) + make_interval(hours => coalesce(s.miss_pledge_due_hours, 72)),
            s.miss_pledge_kobo)
    on conflict (space_id, member_id, day, kind) do update
      set status = 'open', voided_at = null, submitted_at = null, bailed_at = null, confirmed_at = null,
          confirmed_by = null, file_id = null, note = null
      where miss_items.status = 'void' and miss_items.cleared_at is null;  -- CLEAR-OWED
  end if;
end;
$function$;
