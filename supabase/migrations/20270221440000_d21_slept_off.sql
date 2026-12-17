-- D-21 "I slept off" (Reviewer, #27, 17 Dec): one voucher per member per calendar month, counted in
-- the month it is used, with no carry-over. Using it reopens one missed day so the member can tick it
-- as if it were before the cutoff; every tick re-closes the day through close_member_day, so the
-- day %, coins, XP, streak and belt progress are worked out in full as for a normal day (F-18 ledger
-- rules: private.settle moves each key to its new total, nothing is added twice).
--   * Only a missed day: leave, paused, free, pardoned and no-task days are not missed. A day missed
--     because ticking was blocked at its cutoff (DEC-21) is refused too: the block, not the sleep, is
--     why it was missed, and reopening it would not change the result.
--   * Not while a pardon for that day is being decided: the panel decides first.
--   * No deadline: any missed day, however old, while the member has this month's voucher.
--   * The day's missed-day items still open are voided at once, and the day asks for none again even
--     if it closes as missed once more. Submitted, confirmed and paid items are left as they are.
--     A pending extension request for a voided item is closed as expired.
--     [D-21b, 20270221456000, replaces this point: nothing is voided when the voucher is used; the day's
--     items are voided only if the reopened day ends above 80%, and then any bail-out for them is
--     refunded, as for any day that counts.]
--   * The day stays open until the next cutoff after the use (the member's 11pm), at least an hour.
--   * The buddy is told; owners and admins see every use; each use is in audit_log.
--   * One use a month is a unique constraint, so two taps at once give one use (race test:
--     supabase/tests/d21_slept_off_race_local.sh).
--   * Space by Space: space_settings.slept_off, on for WMT.

alter table public.space_settings add column slept_off boolean not null default false;
grant update (slept_off) on public.space_settings to authenticated;
update public.space_settings s set slept_off = true
  from public.spaces sp where sp.id = s.space_id and sp.slug = 'wmt';

create table public.slept_off_uses (
  id          uuid primary key default gen_random_uuid(),
  space_id    uuid not null references public.spaces (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  day         date not null,                               -- the missed day it reopened
  month       date not null check (month = date_trunc('month', month)::date),  -- the month it was used in
  used_at     timestamptz not null default now(),
  open_until  timestamptz not null,
  constraint slept_off_once_a_month unique (space_id, user_id, month),
  constraint slept_off_once_a_day unique (space_id, user_id, day),
  constraint slept_off_after_use check (open_until > used_at)
);
create index slept_off_uses_space_used on public.slept_off_uses (space_id, used_at desc);

alter table public.slept_off_uses enable row level security;
revoke all on public.slept_off_uses from public, anon, authenticated;
grant select on public.slept_off_uses to authenticated;
-- The member sees their own; owners and admins see every use in their Space. Writes go through
-- public.use_slept_off only.
create policy slept_off_uses_select on public.slept_off_uses for select to authenticated
  using (user_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}'));

-- Is p_day reopened by a voucher at p_at?
create function private.slept_off_open(p_space uuid, p_user uuid, p_day date, p_at timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.slept_off_uses u
                  where u.space_id = p_space and u.user_id = p_user and u.day = p_day
                    and u.used_at <= p_at and p_at < u.open_until)
$$;
revoke execute on function private.slept_off_open(uuid, uuid, date, timestamptz) from public, anon, authenticated;

-- The referee (01 7), as the day engine left it, with one exception: while a voucher holds the day
-- open, a tick counts as if it were made before the cutoff.
create or replace function private.task_days_lock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := private.rules_now();
  v_lock timestamptz := private.lock_at(new.space_id, new.owner_id, new.day);
begin
  if new.ticked_at > v_now then
    new.ticked_at := v_now;                       -- a phone's clock can't tick in the future
  end if;
  if new.day > (v_now at time zone private.member_time_zone(new.space_id, new.owner_id))::date then
    raise exception 'day_not_started' using errcode = 'P0001';
  end if;
  if v_now >= v_lock and (new.ticked_at >= v_lock or v_now >= v_lock + interval '14 days')
     and not private.slept_off_open(new.space_id, new.owner_id, new.day, v_now) then
    raise exception 'day_locked' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- D-05 as the paused-buddy note left it, with one exception: a day reopened by a voucher asks for no
-- missed-day items again, even if it closes as missed once more.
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

  if exists (select 1 from public.slept_off_uses where space_id = p_space and user_id = p_user and day = p_day) then
    return;                                                  -- D-21: the voucher settled what the day asks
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

-- What the member can do with this month's voucher: whether the Space has it, whether it is still
-- there, and the day it reopened if it has been used.
create function public.slept_off_state(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  v_month date;
  v_use public.slept_off_uses;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  v_month := date_trunc('month', private.member_date(p_space, v_user))::date;
  select * into v_use from public.slept_off_uses where space_id = p_space and user_id = v_user and month = v_month;
  return jsonb_build_object(
    'enabled', coalesce((select slept_off from public.space_settings where space_id = p_space), false),
    'month', v_month,
    'available', v_use.id is null,
    'used', case when v_use.id is null then null else jsonb_build_object(
              'day', v_use.day, 'used_at', v_use.used_at, 'open_until', v_use.open_until,
              'open', v_now < v_use.open_until) end);
end;
$$;

-- "Yes, I genuinely slept off": spends this month's voucher on p_day and reopens it.
create function public.use_slept_off(p_space uuid, p_day date)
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
  v_item record;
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

  -- The day's missed-day items still open are voided. What was sent, confirmed or paid stays.
  for v_item in
    update public.miss_items set status = 'void', voided_at = now()
     where space_id = p_space and member_id = v_user and day = p_day and status = 'open'
    returning id
  loop
    update public.extension_requests set status = 'expired', decided_at = v_now
     where miss_item_id = v_item.id and status = 'pending';
  end loop;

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

-- The reopened day's list, to tick while the voucher holds it open.
create function public.slept_off_day(p_space uuid, p_day date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_use public.slept_off_uses;
  v_tasks jsonb;
  v_result public.day_results;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into v_use from public.slept_off_uses where space_id = p_space and user_id = v_user and day = p_day;
  if v_use.id is null then raise exception 'not_reopened' using errcode = 'P0001'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id, 'title', t.title, 'must', t.must, 'builtin', t.builtin, 'done', coalesce(d.done, false))
           order by t.must desc, t.title), '[]'::jsonb)
    into v_tasks
    from private.tasks_on(p_space, v_user, p_day) t
    left join public.task_days d on d.task_id = t.id and d.day = p_day;
  select * into v_result from public.day_results where space_id = p_space and user_id = v_user and day = p_day;

  return jsonb_build_object(
    'day', p_day, 'open_until', v_use.open_until, 'open', private.rules_now() < v_use.open_until,
    'status', v_result.status, 'pct', coalesce(v_result.pct, 0),
    'standard_pct', coalesce((select daily_standard_pct from public.space_settings where space_id = p_space), 80),
    'tasks', v_tasks);
end;
$$;

revoke execute on function public.slept_off_state(uuid), public.use_slept_off(uuid, date), public.slept_off_day(uuid, date)
  from public, anon;
grant execute on function public.slept_off_state(uuid), public.use_slept_off(uuid, date), public.slept_off_day(uuid, date)
  to authenticated;
