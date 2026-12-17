-- D-21b (Muheez's decisions on the re-audit, #27, 17 Dec): I slept off clears what the day owes only when the
-- reopened day reaches more than 80%.
--   1. Using the voucher no longer voids anything on its own (use_slept_off). A WhatsApp note nobody has
--      checked yet stays as it is too.
--   2. While the voucher holds the day open, that day's items don't block ticking (overdue_items), the
--      member's own and the buddy's note for it alike.
--   3. When the reopened day ends above the Space's standard (more than 80% for WMT), its items are voided
--      as for any counted day, and any bail-out for them comes back as a refund row (private.settle, F-18).
--      At 80% or below the items stay open and owed, and the voucher is still used for the month.
--   4. The day the voucher is used on counts on its own (Muheez, 17 Dec: "Today counts"). What the
--      reopened day still owes can't make that day missed when it closes; it blocks again only after
--      that cutoff, so from the next day.
-- This replaces D-21's "the day's open items are voided at once, and no money moves back".
-- Each function is otherwise as 20270221450000 (overdue_items, use_slept_off) and 20270221440000
-- (sync_miss_items) left it.

create or replace function private.overdue_items(p_space uuid, p_user uuid, p_at timestamptz)
returns setof public.miss_items
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.miss_items i
   where i.space_id = p_space and i.owner_id = p_user and i.status <> 'void'
     and i.due_at <= p_at
     and coalesce(least(case when i.submitted_via = 'whatsapp' and i.status <> 'confirmed' then null else i.submitted_at end,
                    i.bailed_at, i.confirmed_at), 'infinity') > p_at
     and not (i.member_id = i.owner_id and exists (
           select 1 from public.pardon_requests r
            where r.space_id = i.space_id and r.member_id = i.member_id and r.day = i.day
              and r.created_at <= p_at and coalesce(r.decided_at, 'infinity') > p_at))
     -- D-21b: while I slept off holds the day open, what that day owes doesn't block ticking, and it
     -- can't make the day the voucher was used on missed when that day closes at the window's end
     -- (open_until is that cutoff, so the end is included here). It blocks again from the next day.
     and not exists (select 1 from public.slept_off_uses u
                      where u.space_id = i.space_id and u.user_id = i.member_id and u.day = i.day
                        and u.used_at <= p_at and p_at <= u.open_until)
  union all
  select (jsonb_populate_record(null::public.miss_items, jsonb_build_object(
           'id', s.id, 'space_id', s.space_id, 'owner_id', s.user_id, 'member_id', s.user_id,
           'day', (s.grace_ends_at at time zone 'UTC')::date, 'kind', 'donation', 'due_at', s.grace_ends_at,
           'status', 'open', 'note', 'membership fee'))).*
    from public.subscriptions s
   where s.space_id = p_space and s.user_id = p_user
     and s.status in ('past_due', 'blocked') and s.grace_ends_at is not null and s.grace_ends_at <= p_at
$$;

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

create or replace function public.use_slept_off(p_space uuid, p_day date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  v_today date;
  v_open_until timestamptz;
  v_result public.day_results;
  v_use public.slept_off_uses;
  v_buddy uuid;
  v_name text;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not coalesce((select slept_off from public.space_settings where space_id = p_space), false) then
    raise exception 'slept_off_off' using errcode = 'P0001';
  end if;

  perform private.lock_member_day(p_space, v_user, p_day);
  select * into v_result from public.day_results where space_id = p_space and user_id = v_user and day = p_day;
  if v_result.day is null or v_result.status <> 'missed' then
    raise exception 'not_missed' using errcode = 'P0001';
  end if;
  if v_result.blocked then
    raise exception 'day_blocked' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.pardon_requests where space_id = p_space and member_id = v_user and day = p_day and status = 'open') then
    raise exception 'pardon_open' using errcode = 'P0001';
  end if;

  -- The day stays open until the member's next cutoff after now, and at least an hour.
  v_today := private.member_date(p_space, v_user);
  v_open_until := private.lock_at(p_space, v_user, v_today - 1);
  if v_open_until <= v_now then v_open_until := private.lock_at(p_space, v_user, v_today); end if;
  if v_open_until <= v_now then v_open_until := private.lock_at(p_space, v_user, v_today + 1); end if;
  v_open_until := greatest(v_open_until, v_now + interval '1 hour');

  begin
    insert into public.slept_off_uses (space_id, user_id, day, month, used_at, open_until)
    values (p_space, v_user, p_day, date_trunc('month', v_today)::date, v_now, v_open_until)
    returning * into v_use;
  exception when unique_violation then
    raise exception 'slept_off_used' using errcode = 'P0001';
  end;

  -- D-21b: using the voucher voids nothing by itself. The day's items stay as they are while it is open
  -- (they don't block ticking, see overdue_items), and are voided only if the day ends above the standard.

  v_buddy := private.current_buddy(p_space, v_user);
  select coalesce(first_name, 'Your buddy') into v_name from public.profiles where id = v_user;
  perform private.queue_notification(p_space, v_buddy, 'system',
    left(coalesce(v_name, 'Your buddy') || ' used their I slept off', 80),
    left(coalesce(v_name, 'Your buddy') || ' used their I slept off for ' || to_char(p_day, 'FMDay FMDD FMMonth') || '.', 200),
    '/today', 'slept_off:' || v_use.id);

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_user, 'slept_off.used', 'slept_off_uses', v_use.id,
          jsonb_build_object('day', p_day, 'month', v_use.month, 'open_until', v_open_until));

  return jsonb_build_object('day', p_day, 'used_at', v_use.used_at, 'open_until', v_open_until);
end;
$$;
