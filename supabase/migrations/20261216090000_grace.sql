-- D-06: leave, pardons, comeback mode, pause and support plans (07 App Spec C6; DEC-18, DEC-24).
--
--   Leave      One credit a month (from July 2026 or the month the member joined, whichever is
--              later); one unused credit carries over, to a maximum of 2 (the Space's settings).
--              Booked at least a day ahead, for the current or next month only; cancelled only
--              before the day. A leave day doesn't count and protects the streak (D-03 reads it).
--   Pardon     Only the member's current buddy can ask, never the member; it costs the buddy 10
--              coins. A panel of reviewers chosen by owners and admins (at least 3 active,
--              DEC-18) votes; a strict majority of the active reviewers decides; a reviewer
--              can't vote on their own buddy. Granted: the day becomes 'pardoned' (its missed-day
--              items are voided) and the buddy gets 10 back plus 5. Rejected: nothing back.
--              One request per day missed, within 7 days of it.
--   Comeback   A 3-day plan with up to 3 focus actions. A focus plan, not a pardon: scoring and
--              every missed-day consequence stay the same.
--   Pause      DEC-24: once in 6 months, 7 to 30 days, booked a day ahead, only when nothing is
--              overdue. Paused days are 'paused': no XP or coins, the streak is frozen; the family
--              seat is held. (Pausing the membership fee comes with PAY-04.)
--   Support    A support plan (PIP) with an assigned mentor, started by an owner or admin; the
--              member sees it only while it's active.

alter type public.day_status add value if not exists 'pardoned';
alter type public.day_status add value if not exists 'paused';

-- Leave credits ------------------------------------------------------------------------------------

-- Leave days left in p_month: credits run month by month from the member's first month.
create function private.leave_left(p_space uuid, p_user uuid, p_month date)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.space_settings;
  v_month date;
  v_balance integer := 0;
  v_carry integer := 0;
  v_used integer := 0;
begin
  select * into s from public.space_settings where space_id = p_space;
  select greatest(date '2026-07-01', date_trunc('month', min(created_at))::date) into v_month
    from public.memberships where space_id = p_space and user_id = p_user;
  if v_month is null or v_month > p_month then return 0; end if;
  loop
    v_balance := least(coalesce(s.leave_credits_max, 2), v_carry + coalesce(s.leave_credits_per_month, 1));
    select count(*) into v_used from public.leave_days
     where space_id = p_space and user_id = p_user and status = 'booked'
       and day >= v_month and day < (v_month + interval '1 month')::date;
    exit when v_month >= p_month;
    v_carry := least(1, greatest(0, v_balance - v_used));
    v_month := (v_month + interval '1 month')::date;
  end loop;
  return greatest(0, v_balance - v_used);
end;
$$;

create function private.member_date(p_space uuid, p_user uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$ select (private.rules_now() at time zone private.member_time_zone(p_space, p_user))::date $$;

-- Books a leave day. Returns the leave days left in that month.
create function public.book_leave(p_space uuid, p_day date)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_today date;
  v_month date := date_trunc('month', p_day)::date;
begin
  if v_user is null or not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  v_today := private.member_date(p_space, v_user);
  if p_day <= v_today then raise exception 'book_ahead' using errcode = 'P0001'; end if;
  if v_month > (date_trunc('month', v_today) + interval '1 month')::date then raise exception 'too_far' using errcode = 'P0001'; end if;
  if exists (select 1 from public.free_days where space_id = p_space and day = p_day) then
    raise exception 'already_free' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.leave_days where space_id = p_space and user_id = v_user and day = p_day and status = 'booked') then
    raise exception 'already_booked' using errcode = 'P0001';
  end if;
  if private.leave_left(p_space, v_user, v_month) < 1 then raise exception 'no_leave_left' using errcode = 'P0001'; end if;
  insert into public.leave_days (space_id, user_id, day) values (p_space, v_user, p_day);
  return private.leave_left(p_space, v_user, v_month);
end;
$$;

create function public.cancel_leave(p_space uuid, p_day date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_day <= private.member_date(p_space, v_user) then raise exception 'day_started' using errcode = 'P0001'; end if;
  update public.leave_days set status = 'cancelled', cancelled_at = now()
   where space_id = p_space and user_id = v_user and day = p_day and status = 'booked';
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
end;
$$;

-- Pardons (C6, DEC-18) ------------------------------------------------------------------------------

create table public.pardon_reviewers (
  space_id   uuid not null references public.spaces (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  active     boolean not null default true,
  added_by   uuid references public.profiles (id) on delete set null,
  added_at   timestamptz not null default now(),
  primary key (space_id, user_id)
);

create table public.pardon_requests (
  id            uuid primary key default gen_random_uuid(),
  space_id      uuid not null references public.spaces (id) on delete cascade,
  member_id     uuid not null references public.profiles (id) on delete cascade,
  day           date not null,
  requested_by  uuid references public.profiles (id) on delete set null,
  status        text not null default 'open' check (status in ('open', 'granted', 'rejected')),
  created_at    timestamptz not null default now(),
  decided_at    timestamptz,
  constraint pardon_requests_once unique (space_id, member_id, day)
);

create table public.pardon_votes (
  request_id   uuid not null references public.pardon_requests (id) on delete cascade,
  space_id     uuid not null references public.spaces (id) on delete cascade,
  reviewer_id  uuid not null references public.profiles (id) on delete cascade,
  yes          boolean not null,
  created_at   timestamptz not null default now(),
  primary key (request_id, reviewer_id)
);

-- The buddy on record for a member today (D-07 pairs; a pair counts until its ended_on).
create function private.current_buddy(p_space uuid, p_user uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case when member_a = p_user then member_b else member_a end
    from public.buddy_pairs
   where space_id = p_space and kind = 'buddy' and p_user in (member_a, member_b)
     and started_on <= private.member_date(p_space, p_user)
     and (ended_on is null or private.member_date(p_space, p_user) < ended_on)
   order by started_on desc limit 1
$$;

create function public.set_pardon_reviewer(p_space uuid, p_user uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.has_role(p_space, '{owner,admin}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.memberships where space_id = p_space and user_id = p_user and status = 'active') then
    raise exception 'not_a_member' using errcode = 'P0001';
  end if;
  insert into public.pardon_reviewers as r (space_id, user_id, active, added_by)
  values (p_space, p_user, p_active, private.current_user_id())
  on conflict (space_id, user_id) do update set active = excluded.active;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), case when p_active then 'pardon_panel.added' else 'pardon_panel.removed' end,
          'pardon_reviewers', p_user, '{}'::jsonb);
end;
$$;

-- The buddy stands in: 10 coins, for a missed day within the last 7 days.
create function public.request_pardon(p_space uuid, p_member uuid, p_day date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_id uuid;
begin
  if v_user is null or not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_member = v_user then raise exception 'own_pardon' using errcode = 'P0001'; end if;
  if private.current_buddy(p_space, p_member) is distinct from v_user then raise exception 'not_the_buddy' using errcode = '42501'; end if;
  if not coalesce((select standin_pardon from public.space_settings where space_id = p_space), true) then
    raise exception 'pardons_off' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.day_results where space_id = p_space and user_id = p_member and day = p_day and status = 'missed') then
    raise exception 'not_missed' using errcode = 'P0001';
  end if;
  if p_day < private.member_date(p_space, p_member) - 7 then raise exception 'too_late' using errcode = 'P0001'; end if;
  if (select count(*) from public.pardon_reviewers where space_id = p_space and active) < 3 then
    raise exception 'panel_too_small' using errcode = 'P0001';
  end if;
  if coalesce((select coins from public.member_stats where space_id = p_space and user_id = v_user), 0) < 10 then
    raise exception 'not_enough_coins' using errcode = 'P0001';
  end if;
  insert into public.pardon_requests (space_id, member_id, day, requested_by) values (p_space, p_member, p_day, v_user)
  returning id into v_id;
  perform private.settle('coin_ledger', p_space, v_user, 'pardon:' || v_id, -10, 'Stood in for your buddy''s pardon', p_day);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_user, 'pardon.requested', 'pardon_requests', v_id, jsonb_build_object('member', p_member, 'day', p_day));
  return v_id;
exception when unique_violation then
  raise exception 'already_requested' using errcode = 'P0001';
end;
$$;

-- A reviewer votes. A strict majority of the active reviewers grants it; once a majority can no
-- longer be reached, it's rejected. Returns the request's status.
create function public.vote_pardon(p_request uuid, p_yes boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  r public.pardon_requests;
  v_panel integer;
  v_yes integer;
  v_no integer;
begin
  select * into r from public.pardon_requests where id = p_request for update;
  if r.id is null or not exists (select 1 from public.pardon_reviewers where space_id = r.space_id and user_id = v_user and active) then
    raise exception 'not_on_panel' using errcode = '42501';
  end if;
  if v_user in (r.member_id, r.requested_by) or private.current_buddy(r.space_id, r.member_id) = v_user then
    raise exception 'own_buddy' using errcode = 'P0001';
  end if;
  if r.status <> 'open' then raise exception 'decided' using errcode = 'P0001'; end if;
  insert into public.pardon_votes (request_id, space_id, reviewer_id, yes) values (p_request, r.space_id, v_user, p_yes)
  on conflict (request_id, reviewer_id) do update set yes = excluded.yes;

  select count(*) into v_panel from public.pardon_reviewers where space_id = r.space_id and active;
  select count(*) filter (where yes), count(*) filter (where not yes) into v_yes, v_no from public.pardon_votes where request_id = p_request;
  if v_yes * 2 > v_panel then
    update public.pardon_requests set status = 'granted', decided_at = now() where id = p_request;
    perform private.settle('coin_ledger', r.space_id, r.requested_by, 'pardon:' || r.id || ':granted', 15,
                           'Pardon granted: 10 back and 5 for standing in', r.day);
    perform private.close_member_day(r.space_id, r.member_id, r.day);
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (r.space_id, null, 'pardon.granted', 'pardon_requests', r.id, jsonb_build_object('yes', v_yes, 'panel', v_panel));
    return 'granted';
  elsif (v_panel - v_no) * 2 <= v_panel then
    update public.pardon_requests set status = 'rejected', decided_at = now() where id = p_request;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (r.space_id, null, 'pardon.rejected', 'pardon_requests', r.id, jsonb_build_object('no', v_no, 'panel', v_panel));
    return 'rejected';
  end if;
  return 'open';
end;
$$;

-- Comeback mode -----------------------------------------------------------------------------------------

create table public.comeback_plans (
  id          uuid primary key default gen_random_uuid(),
  space_id    uuid not null references public.spaces (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  start_day   date not null,
  end_day     date not null,
  task_ids    uuid[] not null check (cardinality(task_ids) between 1 and 3),
  created_at  timestamptz not null default now(),
  constraint comeback_three_days check (end_day = start_day + 2)
);

create function public.start_comeback(p_space uuid, p_task_ids uuid[])
returns date
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_today date;
begin
  if v_user is null or not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if coalesce(cardinality(p_task_ids), 0) not between 1 and 3 then raise exception 'one_to_three' using errcode = 'P0001'; end if;
  if exists (select 1 from unnest(p_task_ids) t(id) where not exists (
               select 1 from public.tasks where id = t.id and owner_id = v_user and space_id = p_space)) then
    raise exception 'not_your_action' using errcode = 'P0001';
  end if;
  v_today := private.member_date(p_space, v_user);
  if exists (select 1 from public.comeback_plans where space_id = p_space and user_id = v_user and v_today <= end_day) then
    raise exception 'already_in_comeback' using errcode = 'P0001';
  end if;
  insert into public.comeback_plans (space_id, user_id, start_day, end_day, task_ids)
  values (p_space, v_user, v_today, v_today + 2, p_task_ids);
  return v_today + 2;
end;
$$;

-- Pause (DEC-24) -----------------------------------------------------------------------------------------

create table public.pauses (
  id            uuid primary key default gen_random_uuid(),
  space_id      uuid not null references public.spaces (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  start_day     date not null,
  end_day       date not null,
  created_at    timestamptz not null default now(),
  cancelled_at  timestamptz,
  constraint pauses_length check (end_day - start_day + 1 between 7 and 30)
);

create function public.book_pause(p_space uuid, p_start date, p_days integer)
returns date
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null or not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_days not between 7 and 30 then raise exception 'seven_to_thirty' using errcode = 'P0001'; end if;
  if p_start <= private.member_date(p_space, v_user) then raise exception 'book_ahead' using errcode = 'P0001'; end if;
  if exists (select 1 from private.overdue_items(p_space, v_user, private.rules_now())) then
    raise exception 'something_overdue' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.pauses where space_id = p_space and user_id = v_user and cancelled_at is null
              and start_day > p_start - interval '6 months') then
    raise exception 'once_in_six_months' using errcode = 'P0001';
  end if;
  insert into public.pauses (space_id, user_id, start_day, end_day) values (p_space, v_user, p_start, p_start + p_days - 1);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_user, 'pause.booked', 'pauses', v_user, jsonb_build_object('start', p_start, 'days', p_days));
  return p_start + p_days - 1;
end;
$$;

create function public.cancel_pause(p_space uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
begin
  update public.pauses set cancelled_at = now()
   where space_id = p_space and user_id = v_user and cancelled_at is null and start_day > private.member_date(p_space, v_user);
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
end;
$$;

-- Support plans (C6) ---------------------------------------------------------------------------------------

create table public.support_plans (
  id          uuid primary key default gen_random_uuid(),
  space_id    uuid not null references public.spaces (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  mentor_id   uuid references public.profiles (id) on delete set null,
  started_on  date not null default current_date,
  ended_on    date,
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);

create function public.start_support_plan(p_space uuid, p_user uuid, p_mentor uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not private.has_role(p_space, '{owner,admin}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  insert into public.support_plans (space_id, user_id, mentor_id, created_by) values (p_space, p_user, p_mentor, private.current_user_id())
  returning id into v_id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'support_plan.started', 'support_plans', v_id, jsonb_build_object('member', p_user, 'mentor', p_mentor));
  return v_id;
end;
$$;

create function public.end_support_plan(p_plan uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_space uuid := (select space_id from public.support_plans where id = p_plan);
begin
  if v_space is null or not private.has_role(v_space, '{owner,admin}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  update public.support_plans set ended_on = current_date where id = p_plan and ended_on is null;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_space, private.current_user_id(), 'support_plan.ended', 'support_plans', p_plan, '{}'::jsonb);
end;
$$;

-- The day engine, now with paused and pardoned days (D-05's function, extended) ---------------------------

create or replace function private.close_member_day(p_space uuid, p_user uuid, p_day date)
returns public.day_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.space_settings;
  v_total integer := 0;
  v_done integer := 0;
  v_must_missed boolean := false;
  v_status public.day_status;
  v_pct integer := 0;
  v_old public.day_results;
  v_buddy uuid;
  v_blocked boolean := false;
begin
  if private.rules_now() < private.lock_at(p_space, p_user, p_day) then
    return null;
  end if;
  select * into s from public.space_settings where space_id = p_space;

  if exists (select 1 from public.free_days where space_id = p_space and day = p_day) then
    v_status := 'free';
  elsif exists (select 1 from public.pauses
                 where space_id = p_space and user_id = p_user and cancelled_at is null and p_day between start_day and end_day) then
    v_status := 'paused';                                    -- DEC-24: nothing counts; the streak is frozen
  elsif exists (select 1 from public.leave_days
                 where space_id = p_space and user_id = p_user and day = p_day and status = 'booked') then
    v_status := 'leave';
  else
    -- DEC-21: a day on which ticking was blocked (something overdue at the lock) is a missed day.
    v_blocked := coalesce(s.blocked_day_is_missed, true)
      and exists (select 1 from private.overdue_items(p_space, p_user, private.lock_at(p_space, p_user, p_day)));
    select count(*), count(*) filter (where d.done), coalesce(bool_or(t.must and not coalesce(d.done, false)), false)
      into v_total, v_done, v_must_missed
      from private.tasks_on(p_space, p_user, p_day) t
      left join public.task_days d on d.task_id = t.id and d.day = p_day;
    if v_total = 0 then
      v_status := case when v_blocked then 'missed' else 'no_tasks' end;
    else
      v_pct := floor(v_done * 100.0 / v_total);
      v_status := case
        when v_blocked then 'missed'
        when v_must_missed and coalesce(s.non_negotiable_miss_is_missed_day, true) then 'missed'
        when v_done = v_total then 'perfect'
        when v_done * 100 >= coalesce(s.daily_standard_pct, 80) * v_total then 'met'
        else 'missed'
      end;
    end if;
  end if;

  -- A granted pardon (C6) turns a missed day into a pardoned one.
  if v_status = 'missed' and exists (select 1 from public.pardon_requests
                                      where space_id = p_space and member_id = p_user and day = p_day and status = 'granted') then
    v_status := 'pardoned';
  end if;

  select * into v_old from public.day_results where space_id = p_space and user_id = p_user and day = p_day;
  insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, blocked)
  values (p_space, p_user, p_day, v_status, v_total, v_done, v_pct, v_must_missed, v_blocked)
  on conflict (space_id, user_id, day) do update
    set status = excluded.status, tasks_total = excluded.tasks_total, tasks_done = excluded.tasks_done,
        pct = excluded.pct, must_missed = excluded.must_missed, blocked = excluded.blocked, corrected_at = now()
    where (day_results.status, day_results.tasks_total, day_results.tasks_done, day_results.must_missed)
          is distinct from (excluded.status, excluded.tasks_total, excluded.tasks_done, excluded.must_missed);
  if v_old.day is not null and (v_old.status, v_old.tasks_total, v_old.tasks_done, v_old.must_missed)
       is distinct from (v_status, v_total, v_done, v_must_missed) then
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (p_space, null, 'day.corrected', 'day_results', p_user,
            jsonb_build_object('day', p_day, 'from', v_old.status, 'to', v_status,
                               'done', v_done, 'total', v_total));
  end if;

  -- Coins and XP for the day (+1 / +3, 10 / 20 XP; never both).
  perform private.settle('coin_ledger', p_space, p_user, 'day:' || p_day,
    case v_status when 'perfect' then 3 when 'met' then 1 else 0 end, 'Day ' || v_status::text, p_day);
  perform private.settle('xp_ledger', p_space, p_user, 'day:' || p_day,
    case v_status when 'perfect' then 20 when 'met' then 10 else 0 end, 'Day ' || v_status::text, p_day);

  -- The buddy on record that day gets +1 coin when the member is perfect (C10).
  select case when member_a = p_user then member_b else member_a end into v_buddy
    from public.buddy_pairs
   where space_id = p_space and kind = 'buddy' and p_user in (member_a, member_b)
     and started_on <= p_day and (ended_on is null or p_day < ended_on)
   order by started_on desc limit 1;
  if v_buddy is not null then
    perform private.settle('coin_ledger', p_space, v_buddy, 'buddy:' || p_user || ':' || p_day,
      case when v_status = 'perfect' then 1 else 0 end, 'Your buddy had a perfect day', p_day);
  end if;

  -- The missed-day items the Space asks for (D-05), or none if the day isn't (or is no longer) missed.
  perform private.sync_miss_items(p_space, p_user, p_day, v_status = 'missed', v_buddy);

  perform private.refresh_streak(p_space, p_user);
  return v_status;
end;
$$;

-- Today's one read, with days off and comeback focus (D-02's my_day, extended) --------------------

create or replace function public.my_day(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  v_tz text;
  v_day date;
  v_lock timestamptz;
  v_standard integer;
  v_next date;
  v_tasks jsonb;
  v_stats jsonb;
  v_family jsonb;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;

  v_tz := private.member_time_zone(p_space, v_user);
  v_day := (v_now at time zone v_tz)::date;
  if v_now < private.lock_at(p_space, v_user, v_day - 1) then
    v_day := v_day - 1;
  end if;
  v_lock := private.lock_at(p_space, v_user, v_day);
  v_standard := coalesce((select daily_standard_pct from public.space_settings where space_id = p_space), 80);
  v_next := (date_trunc('month', v_day) + interval '1 month')::date;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id, 'title', t.title, 'anchor', t.anchor, 'at_time', to_char(t.at_time, 'HH24:MI'),
           'must', t.must, 'goal_id', t.goal_id, 'pillar', g.pillar, 'done', coalesce(d.done, false))
           order by t.title), '[]'::jsonb)
    into v_tasks
    from private.tasks_on(p_space, v_user, v_day) t
    join public.goals g on g.id = t.goal_id
    left join public.task_days d on d.task_id = t.id and d.day = v_day;

  select jsonb_build_object('coins', coalesce(m.coins, 0), 'xp', coalesce(m.xp, 0),
                            'streak', coalesce(m.streak, 0), 'best_streak', coalesce(m.best_streak, 0))
    into v_stats
    from (select 1) one
    left join public.member_stats m on m.space_id = p_space and m.user_id = v_user;

  -- The member's current family: everyone in it, with today's progress where they may see it.
  select jsonb_build_object(
           'id', f.id, 'name', f.name,
           'members', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'user_id', fm.user_id, 'first_name', p.first_name, 'me', fm.user_id = v_user,
                      'buddy', exists (select 1 from public.buddy_pairs bp
                                        where bp.family_id = f.id and bp.kind = 'buddy'
                                          and v_user in (bp.member_a, bp.member_b) and fm.user_id in (bp.member_a, bp.member_b)
                                          and fm.user_id <> v_user and bp.started_on <= v_day
                                          and (bp.ended_on is null or v_day < bp.ended_on)),
                      'pct', case when fm.user_id = v_user or private.family_can_see(fm.user_id) then (
                               select case when count(*) = 0 then null
                                           else floor(count(*) filter (where d.done) * 100.0 / count(*))::int end
                                 from private.tasks_on(p_space, fm.user_id, v_day) t
                                 left join public.task_days d on d.task_id = t.id and d.day = v_day)
                             end)
                      order by fm.user_id <> v_user, p.first_name)
               from public.buddy_family_members fm
               join public.profiles p on p.id = fm.user_id
              where fm.family_id = f.id and fm.joined_on <= v_day and (fm.left_on is null or fm.left_on > v_day)), '[]'::jsonb))
    into v_family
    from public.buddy_family_members me
    join public.buddy_families f on f.id = me.family_id
   where me.space_id = p_space and me.user_id = v_user
     and me.joined_on <= v_day and (me.left_on is null or me.left_on > v_day)
   limit 1;

  return jsonb_build_object(
    'day', v_day,
    'now', v_now,
    'lock_at', v_lock,
    'time_zone', v_tz,
    'standard_pct', v_standard,
    'tasks', v_tasks,
    'result', (select jsonb_build_object('status', r.status, 'pct', r.pct) from public.day_results r
                where r.space_id = p_space and r.user_id = v_user and r.day = v_day),
    'yesterday', (select jsonb_build_object('status', r.status, 'pct', r.pct) from public.day_results r
                   where r.space_id = p_space and r.user_id = v_user and r.day = v_day - 1),
    'stats', v_stats,
    -- This week (Monday to the open day): days on track so far.
    'week', (select jsonb_build_object('on_track', count(*) filter (where r.status in ('met', 'perfect')),
                                       'closed', count(*))
               from public.day_results r
              where r.space_id = p_space and r.user_id = v_user
                and r.day >= v_day - (extract(isodow from v_day)::int - 1) and r.day < v_day),
    'family', v_family,
    'has_goals', exists (select 1 from public.goals where space_id = p_space and owner_id = v_user
                          and month = date_trunc('month', v_day)::date and dropped_from is null),
    -- The month-end window is open and next month has no goals yet (C7): plan it.
    'plan_month', case when private.goal_window_open(v_next, v_user)
                         and not exists (select 1 from public.goals where space_id = p_space and owner_id = v_user and month = v_next)
                       then v_next end,
    -- D-06: a day that doesn't count (free, paused or leave), and comeback mode's focus actions.
    'day_off', case
      when exists (select 1 from public.free_days where space_id = p_space and day = v_day) then 'free'
      when exists (select 1 from public.pauses where space_id = p_space and user_id = v_user and cancelled_at is null
                    and v_day between start_day and end_day) then 'paused'
      when exists (select 1 from public.leave_days where space_id = p_space and user_id = v_user and day = v_day and status = 'booked') then 'leave'
    end,
    'focus', (select to_jsonb(c.task_ids) from public.comeback_plans c
               where c.space_id = p_space and c.user_id = v_user and v_day between c.start_day and c.end_day
               order by c.created_at desc limit 1)
  );
end;
$$;

-- RLS ---------------------------------------------------------------------------------------------------
alter table public.pardon_reviewers enable row level security;
alter table public.pardon_requests enable row level security;
alter table public.pardon_votes enable row level security;
alter table public.comeback_plans enable row level security;
alter table public.pauses enable row level security;
alter table public.support_plans enable row level security;
revoke all on public.pardon_reviewers, public.pardon_requests, public.pardon_votes, public.comeback_plans,
  public.pauses, public.support_plans from public, anon, authenticated;
grant select on public.pardon_reviewers, public.pardon_requests, public.pardon_votes, public.comeback_plans,
  public.pauses, public.support_plans to authenticated;

-- Everyone in the Space can see who is on the panel.
create policy pardon_reviewers_select on public.pardon_reviewers for select to authenticated
  using (private.is_member(space_id));
-- A request: the member, the buddy who asked, the panel, owners and admins.
create policy pardon_requests_select on public.pardon_requests for select to authenticated
  using (member_id = (select private.current_user_id()) or requested_by = (select private.current_user_id())
         or private.has_role(space_id, '{owner,admin}')
         or exists (select 1 from public.pardon_reviewers r where r.space_id = pardon_requests.space_id
                     and r.user_id = (select private.current_user_id()) and r.active));
-- A vote: the reviewer who cast it, owners and admins.
create policy pardon_votes_select on public.pardon_votes for select to authenticated
  using (reviewer_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}'));
create policy comeback_plans_select on public.comeback_plans for select to authenticated
  using (user_id = (select private.current_user_id()));
create policy pauses_select on public.pauses for select to authenticated
  using (user_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}'));
-- The member sees an active plan; the mentor theirs; owners and admins all.
create policy support_plans_select on public.support_plans for select to authenticated
  using ((user_id = (select private.current_user_id()) and ended_on is null)
         or mentor_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}'));

revoke execute on function public.book_leave(uuid, date), public.cancel_leave(uuid, date), public.set_pardon_reviewer(uuid, uuid, boolean),
  public.request_pardon(uuid, uuid, date), public.vote_pardon(uuid, boolean), public.start_comeback(uuid, uuid[]),
  public.book_pause(uuid, date, integer), public.cancel_pause(uuid), public.start_support_plan(uuid, uuid, uuid),
  public.end_support_plan(uuid) from public, anon;
grant execute on function public.book_leave(uuid, date), public.cancel_leave(uuid, date), public.set_pardon_reviewer(uuid, uuid, boolean),
  public.request_pardon(uuid, uuid, date), public.vote_pardon(uuid, boolean), public.start_comeback(uuid, uuid[]),
  public.book_pause(uuid, date, integer), public.cancel_pause(uuid), public.start_support_plan(uuid, uuid, uuid),
  public.end_support_plan(uuid) to authenticated;
revoke execute on function private.leave_left(uuid, uuid, date), private.member_date(uuid, uuid), private.current_buddy(uuid, uuid)
  from public, anon, authenticated;

-- For the app: leave days left this month and next.
create function public.my_leave(p_space uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'this_month', private.leave_left(p_space, private.current_user_id(), date_trunc('month', private.member_date(p_space, private.current_user_id()))::date),
    'next_month', private.leave_left(p_space, private.current_user_id(), (date_trunc('month', private.member_date(p_space, private.current_user_id())) + interval '1 month')::date))
  where private.is_member(p_space)
$$;
revoke execute on function public.my_leave(uuid) from public, anon;
grant execute on function public.my_leave(uuid) to authenticated;

-- For the Leave and grace screen ---------------------------------------------------------------------

-- My buddy's missed days in the last 7 that nobody has asked a pardon for yet (I could stand in).
create function public.pardonable_days(p_space uuid)
returns table (member_id uuid, first_name text, day date)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select private.current_user_id() as id),
       buddy as (select b.id from me, lateral (select private.current_buddy(p_space, me.id) as id) b where b.id is not null)
  select r.user_id, p.first_name, r.day
    from public.day_results r
    join buddy on buddy.id = r.user_id
    join public.profiles p on p.id = r.user_id
   where r.space_id = p_space and r.status = 'missed'
     and private.current_buddy(p_space, r.user_id) = (select id from me)
     and r.day >= private.member_date(p_space, r.user_id) - 7
     and not exists (select 1 from public.pardon_requests q where q.space_id = p_space and q.member_id = r.user_id and q.day = r.day)
   order by r.day desc
$$;

-- Open requests a panel member can vote on (not their own buddy's), with the votes so far.
create function public.pardons_to_review(p_space uuid)
returns table (id uuid, member_name text, buddy_name text, day date, yes integer, no integer, panel integer, my_vote boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select q.id, m.first_name, b.first_name, q.day,
         (select count(*)::int from public.pardon_votes v where v.request_id = q.id and v.yes),
         (select count(*)::int from public.pardon_votes v where v.request_id = q.id and not v.yes),
         (select count(*)::int from public.pardon_reviewers r where r.space_id = p_space and r.active),
         (select v.yes from public.pardon_votes v where v.request_id = q.id and v.reviewer_id = private.current_user_id())
    from public.pardon_requests q
    join public.profiles m on m.id = q.member_id
    left join public.profiles b on b.id = q.requested_by
   where q.space_id = p_space and q.status = 'open'
     and exists (select 1 from public.pardon_reviewers r where r.space_id = p_space and r.user_id = private.current_user_id() and r.active)
     and private.current_user_id() not in (q.member_id, coalesce(q.requested_by, '00000000-0000-0000-0000-000000000000'::uuid))
   order by q.created_at
$$;

revoke execute on function public.pardonable_days(uuid), public.pardons_to_review(uuid) from public, anon;
grant execute on function public.pardonable_days(uuid), public.pardons_to_review(uuid) to authenticated;
