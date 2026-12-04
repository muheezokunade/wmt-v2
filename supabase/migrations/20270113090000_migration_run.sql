-- MG-01 part 2, slice 1: moving the old app's members into v2 (docs/migration-map.md; Dec-42).
--
-- How it runs: a read-only export of the frozen old app is loaded into the staging tables below
-- (migration.old_*). Accounts are created first through Supabase Auth's admin API (matched by
-- email), never by writing auth.users here. Then migration.run(p_email) moves, in order and each
-- step idempotent through migration.id_map:
--   1. members: profile first name, gender and time zone where still empty; WMT membership
--   2. families and who is in them
--   3. buddy and support pairs; pairs that break v2's rules are reported, not moved (decision 3)
--   4. goals and actions, Option A (decision 4): for each month of a member's history, one goal
--      per pillar ("Faith (moved from old app)") holding that month's old actions. From the
--      current month on, prayer actions are not copied: the five are built in (D-14); a
--      non-negotiable one makes that built-in prayer MUST.
--   5. check-ins: every tick, history included (decision 1)
-- Slice 2 closes the migrated days (results, streaks, XP), brings coins without paying day coins
-- twice (decision 2), belts, obligations, payments and the journal with its images (decision 5).
-- Problems go to migration.issues for an admin, never silently dropped.
--
-- The migration schema is private: only the database owner (the migration runner) can use it.

create schema if not exists migration;
revoke all on schema migration from public, anon, authenticated;

create table migration.id_map (
  old_table  text not null,
  old_id     text not null,
  new_id     uuid not null,
  moved_at   timestamptz not null default now(),
  primary key (old_table, old_id)
);

create table migration.issues (
  id         bigint generated always as identity primary key,
  run_at     timestamptz not null default now(),
  kind       text not null,                  -- no_v2_account, pair_breaks_rules, prayer_to_builtin, ...
  old_table  text not null,
  old_id     text not null,
  detail     jsonb not null default '{}',
  unique (kind, old_table, old_id)           -- a re-run doesn't repeat a report
);

-- The export (only what the move needs; column names as in the old app).
create table migration.old_users (id uuid primary key, email text not null, is_active boolean, is_admin boolean, created_at timestamptz);
create table migration.old_user_profiles (user_id uuid primary key, display_name text, gender text, timezone text);
create table migration.old_onboarding_profiles (user_id uuid primary key, preferred_name text, gender text);
create table migration.old_families (id uuid primary key, name text not null);
create table migration.old_family_members (user_id uuid primary key, family_id uuid not null, assigned_at timestamptz);
create table migration.old_buddy_relationships (id uuid primary key, user_one_id uuid, user_two_id uuid, status text,
                                                started_at timestamptz, ended_at timestamptz);
create table migration.old_support_connections (host_id uuid, member_id uuid, created_at timestamptz, primary key (host_id, member_id));
create table migration.old_goals (id uuid primary key, user_id uuid not null, pillar text not null, text text not null,
                                  schedule smallint[] not null default '{}', start_date date, end_date date,
                                  reminder_time time, non_negotiable boolean not null default false,
                                  pause_dates date[] not null default '{}', created_at timestamptz);
create table migration.old_checkins (id uuid primary key, goal_id uuid not null, user_id uuid not null, date date not null,
                                     completed boolean not null, updated_at timestamptz);

-- A uuid that is always the same for the same text: re-runs write the same mutation ids.
create function migration.stable_uuid(p text) returns uuid language sql immutable as $$ select md5(p)::uuid $$;

create function migration.remember(p_table text, p_old text, p_new uuid) returns uuid
language sql as $$
  insert into migration.id_map (old_table, old_id, new_id) values (p_table, p_old, p_new)
  on conflict (old_table, old_id) do update set new_id = migration.id_map.new_id
  returning new_id
$$;

create function migration.new_id(p_table text, p_old text) returns uuid
language sql stable as $$ select new_id from migration.id_map where old_table = p_table and old_id = p_old $$;

create function migration.report(p_kind text, p_table text, p_old text, p_detail jsonb default '{}') returns void
language sql as $$
  insert into migration.issues (kind, old_table, old_id, detail) values (p_kind, p_table, p_old, p_detail)
  on conflict (kind, old_table, old_id) do update set detail = excluded.detail, run_at = now()
$$;

-- Moves everyone, or one member (p_email). Returns what was moved in this run.
create function migration.run(p_email text default null)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_today date := (private.rules_now() at time zone 'Africa/Lagos')::date;
  v_this_month date := date_trunc('month', (private.rules_now() at time zone 'Africa/Lagos'))::date;
  r record;
  v_user uuid;
  v_family uuid;
  v_goal uuid;
  v_task uuid;
  v_counts jsonb := '{}';
  v_n integer;
begin
  if v_space is null then raise exception 'no WMT space'; end if;

  drop table if exists mig_people;
  drop table if exists mig_months;
  create temp table mig_people on commit drop as
  select u.* from migration.old_users u where p_email is null or lower(u.email) = lower(p_email);

  -- 1. Members: matched by email to the account Supabase Auth already holds.
  v_n := 0;
  for r in select p.*, a.id as auth_id, up.display_name, up.gender as up_gender, up.timezone, op.preferred_name, op.gender as op_gender
             from mig_people p
             left join auth.users a on lower(a.email) = lower(p.email)
             left join migration.old_user_profiles up on up.user_id = p.id
             left join migration.old_onboarding_profiles op on op.user_id = p.id loop
    if r.auth_id is null then
      perform migration.report('no_v2_account', 'users', r.id::text, jsonb_build_object('email', r.email));
      continue;
    end if;
    v_user := migration.remember('users', r.id::text, r.auth_id);
    -- Only fill what is still empty: a member's own edits in v2 win.
    update public.profiles pr
       set first_name = coalesce(pr.first_name,
                                 nullif(left(btrim(coalesce(r.preferred_name, split_part(btrim(r.display_name), ' ', 1))), 40), '')),
           gender = coalesce(pr.gender,
                             case coalesce(r.op_gender, r.up_gender) when 'male' then 'brother' when 'female' then 'sister'
                                  when 'brother' then 'brother' when 'sister' then 'sister' end),
           time_zone = case when pr.time_zone = 'Africa/Lagos' and r.timezone is not null and private.is_valid_time_zone(r.timezone)
                            then r.timezone else pr.time_zone end
     where pr.id = v_user;
    insert into public.memberships (space_id, user_id, role, status)
    values (v_space, v_user, case when r.is_admin then 'admin' else 'member' end::public.space_role,
            case when coalesce(r.is_active, true) then 'active' else 'left' end)
    on conflict (user_id, space_id) do nothing;
    v_n := v_n + 1;
  end loop;
  v_counts := v_counts || jsonb_build_object('members', v_n);

  -- 2. Families, and who is in them.
  for r in select f.* from migration.old_families f
            where exists (select 1 from migration.old_family_members m join mig_people p on p.id = m.user_id where m.family_id = f.id) loop
    v_family := migration.new_id('families', r.id::text);
    if v_family is null then
      insert into public.buddy_families (space_id, name) values (v_space, r.name) returning id into v_family;
      perform migration.remember('families', r.id::text, v_family);
    end if;
  end loop;
  v_n := 0;
  for r in select m.*, migration.new_id('users', m.user_id::text) as uid, migration.new_id('families', m.family_id::text) as fid
             from migration.old_family_members m join mig_people p on p.id = m.user_id loop
    continue when r.uid is null or r.fid is null;
    if not exists (select 1 from public.buddy_family_members where space_id = v_space and user_id = r.uid and left_on is null) then
      insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
      values (v_space, r.fid, r.uid, coalesce((r.assigned_at at time zone 'Africa/Lagos')::date, v_today));
      v_n := v_n + 1;
    end if;
  end loop;
  v_counts := v_counts || jsonb_build_object('family_members', v_n);

  -- 3. Pairs: only inside one family, and buddies only of the same gender (DEC-16, DEC-25).
  v_n := 0;
  for r in
    select 'buddy' as kind, b.id::text as old_id, b.user_one_id as a, b.user_two_id as b,
           (b.started_at at time zone 'Africa/Lagos')::date as started_on, (b.ended_at at time zone 'Africa/Lagos')::date as ended_on
      from migration.old_buddy_relationships b
     where b.status = 'active' and (b.user_one_id in (select id from mig_people) or b.user_two_id in (select id from mig_people))
    union all
    select 'support', s.host_id || ':' || s.member_id, s.host_id, s.member_id, (s.created_at at time zone 'Africa/Lagos')::date, null
      from migration.old_support_connections s
     where s.host_id in (select id from mig_people) or s.member_id in (select id from mig_people) loop
    continue when migration.new_id('pairs', r.old_id) is not null;
    declare
      ua uuid := migration.new_id('users', r.a::text);
      ub uuid := migration.new_id('users', r.b::text);
      fa uuid; fb uuid; ga text; gb text;
    begin
      -- The other member hasn't moved yet (a one-member run): the pair waits for them.
      continue when ua is null or ub is null;
      select family_id into fa from public.buddy_family_members where space_id = v_space and user_id = ua and left_on is null;
      select family_id into fb from public.buddy_family_members where space_id = v_space and user_id = ub and left_on is null;
      select gender into ga from public.profiles where id = ua;
      select gender into gb from public.profiles where id = ub;
      if fa is null or fa is distinct from fb
         or (r.kind = 'buddy' and (ga is null or ga is distinct from gb)) then
        perform migration.report('pair_breaks_rules', case when r.kind = 'buddy' then 'buddy_relationships' else 'buddy_support_connections' end,
          r.old_id, jsonb_build_object('kind', r.kind, 'same_family', fa is not distinct from fb and fa is not null, 'genders', jsonb_build_array(ga, gb)));
        continue;
      end if;
      begin
        insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on, ended_on)
        values (v_space, fa, least(ua, ub), greatest(ua, ub), r.kind, coalesce(r.started_on, v_today), r.ended_on)
        returning id into v_goal;
        perform migration.remember('pairs', r.old_id, v_goal);
        v_n := v_n + 1;
      exception when others then
        -- e.g. a member who already has a buddy in v2: reported for an admin, the run goes on.
        perform migration.report('pair_refused', 'buddy_relationships', r.old_id, jsonb_build_object('error', sqlerrm));
      end;
    end;
  end loop;
  v_counts := v_counts || jsonb_build_object('pairs', v_n);

  -- 4. Goals and actions (Option A): each old action, month by month, under that month's pillar goal.
  create temp table mig_months on commit drop as
  select g.*, migration.new_id('users', g.user_id::text) as uid, m::date as month,
         greatest(coalesce(g.start_date, (g.created_at at time zone 'Africa/Lagos')::date, m::date), m::date) as from_day,
         least(coalesce(g.end_date, (m + interval '1 month - 1 day')::date), (m + interval '1 month - 1 day')::date) as to_day
    from migration.old_goals g
    join mig_people p on p.id = g.user_id
    cross join lateral generate_series(
      date_trunc('month', coalesce(g.start_date, (g.created_at at time zone 'Africa/Lagos')::date, v_today)),
      date_trunc('month', greatest(coalesce(g.end_date, v_this_month), coalesce(g.start_date, v_this_month))),
      interval '1 month') m
   where migration.new_id('users', g.user_id::text) is not null;
  delete from mig_months where to_day < from_day;
  -- An action under a pillar v2 doesn't know is reported, not guessed.
  for r in select distinct on (id) * from mig_months where lower(pillar) not in ('faith', 'health', 'learning', 'work') loop
    perform migration.report('unknown_pillar', 'goals', r.id::text, jsonb_build_object('pillar', r.pillar, 'text', r.text));
  end loop;
  delete from mig_months where lower(pillar) not in ('faith', 'health', 'learning', 'work');

  -- From this month on, prayer actions become the built-in five (D-14); reported for the record.
  for r in select distinct on (id) * from mig_months
            where month >= v_this_month and lower(text) ~ '(pray|salah|salat|fajr|dhuhr|zuhr|asr|maghrib|isha)' loop
    perform migration.report('prayer_to_builtin', 'goals', r.id::text, jsonb_build_object('text', r.text, 'non_negotiable', r.non_negotiable));
    if r.non_negotiable then
      update public.tasks t set must = true
       where t.space_id = v_space and t.owner_id = r.uid and t.builtin is not null and t.effective_to is null
         and (lower(r.text) ~ ('\m' || t.builtin || '\M') or lower(r.text) ~ 'all five|5 prayers|five prayers');
    end if;
  end loop;
  delete from mig_months where month >= v_this_month and lower(text) ~ '(pray|salah|salat|fajr|dhuhr|zuhr|asr|maghrib|isha)';

  v_n := 0;
  for r in select * from mig_months order by uid, month, pillar, id loop
    v_goal := migration.new_id('goals', r.uid || ':' || r.month || ':' || lower(r.pillar));
    if v_goal is null then
      insert into public.goals (space_id, owner_id, month, pillar, title, target_value, target_unit, position)
      values (v_space, r.uid, r.month, lower(r.pillar)::public.pillar, initcap(r.pillar) || ' (moved from old app)',
              greatest(1, (select count(*) from mig_months x cross join generate_series(x.from_day, x.to_day, interval '1 day') d
                            where x.uid = r.uid and x.month = r.month and x.pillar = r.pillar
                              and (cardinality(x.schedule) = 0 or extract(dow from d)::smallint = any (x.schedule)))::integer),
              'actions',
              (select count(*) from public.goals where owner_id = r.uid and month = r.month and space_id = v_space))
      returning id into v_goal;
      perform migration.remember('goals', r.uid || ':' || r.month || ':' || lower(r.pillar), v_goal);
    end if;
    continue when migration.new_id('tasks', r.id || ':' || r.month) is not null;
    insert into public.tasks (space_id, owner_id, goal_id, series_id, title, schedule, days, anchor, at_time, must,
                              effective_from, effective_to)
    values (v_space, r.uid, v_goal, migration.stable_uuid('series:' || r.id), left(btrim(r.text), 120),
            case when cardinality(r.schedule) = 0 then 'daily' else 'days' end::public.task_schedule,
            case when cardinality(r.schedule) = 0 then null else (select array_agg(distinct x order by x) from unnest(r.schedule) x) end,
            case when r.reminder_time is null then 'any_time' else 'at_time' end::public.time_anchor, r.reminder_time,
            r.non_negotiable, r.from_day, r.to_day)
    returning id into v_task;
    perform migration.remember('tasks', r.id || ':' || r.month, v_task);
    if cardinality(r.pause_dates) > 0 then
      perform migration.report('task_pause_dates', 'goals', r.id::text, jsonb_build_object('pause_dates', r.pause_dates));
    end if;
    v_n := v_n + 1;
  end loop;
  v_counts := v_counts || jsonb_build_object('actions', v_n);

  -- 5. Check-ins: every tick, onto the action's version for that month. The day lock is for
  --    members ticking now, not for history, so it is off while history goes in.
  alter table public.task_days disable trigger task_days_lock;
  insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select v_space, migration.new_id('tasks', c.goal_id || ':' || date_trunc('month', c.date)::date), migration.new_id('users', c.user_id::text),
         c.date, c.completed, coalesce(c.updated_at, c.date + time '20:00'), migration.stable_uuid('checkin:' || c.id)
    from migration.old_checkins c
    join mig_people p on p.id = c.user_id
   where c.date <= v_today
     and migration.new_id('tasks', c.goal_id || ':' || date_trunc('month', c.date)::date) is not null
  on conflict do nothing;
  get diagnostics v_n = row_count;
  alter table public.task_days enable trigger task_days_lock;
  v_counts := v_counts || jsonb_build_object('checkins', v_n);

  return v_counts;
end;
$$;

revoke all on all tables in schema migration from public, anon, authenticated;
revoke execute on all functions in schema migration from public, anon, authenticated;
