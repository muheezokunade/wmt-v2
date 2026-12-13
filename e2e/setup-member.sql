-- QA-01: the staging test member's profile, WMT membership and one goal. STAGING ONLY (the
-- workflow refuses the production project before this runs). Safe to run again.
\set ON_ERROR_STOP on
-- One test member per pull request: psql -v email=qa-e2e+pr123@example.test (default qa-e2e@example.test).
\if :{?email}
\else
  \set email 'qa-e2e@example.test'
\endif
-- One transaction, so the setting and the block that reads it run on the same connection: DB_URL
-- can be a transaction pooler, where each statement may land on another server connection
-- (12 Dec: "unrecognized configuration parameter wmt.e2e_email").
begin;
select set_config('wmt.e2e_email', :'email', true);
do $$
declare
  v_email text := current_setting('wmt.e2e_email');
  v_user uuid := (select id from auth.users where email = v_email);
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_month date := date_trunc('month', (now() at time zone 'Africa/Lagos')::date)::date;
  v_goal uuid;
begin
  if v_email !~ '^qa-e2e(\+pr\d+)?@example\.test$' then raise exception 'Not a test member address'; end if;
  if v_user is null then raise exception 'The test member has not been created yet (e2e/setup-member.mjs)'; end if;
  if v_space is null then raise exception 'The WMT Space is missing'; end if;

  -- Name, 18+, Lagos, family visibility; Brother/Sister only if not set yet (DEC-33).
  update public.profiles
     set first_name = 'Quinn', adult_confirmed_at = coalesce(adult_confirmed_at, now()), time_zone = 'Africa/Lagos',
         family_visibility_at = coalesce(family_visibility_at, now()), gender = coalesce(gender, 'sister')
   where id = v_user;

  insert into public.memberships (space_id, user_id, role, status)
  values (v_space, v_user, 'member', 'active')
  on conflict (user_id, space_id) do update set status = 'active';
  -- A-02: the family consent is per Space. Guarded so this also runs on a database without A-02 yet.
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'memberships' and column_name = 'family_visibility_at') then
    execute 'update public.memberships set family_visibility_at = coalesce(family_visibility_at, now())
              where space_id = $1 and user_id = $2' using v_space, v_user;
  end if;

  -- One goal this month with three daily actions from today (one MUST).
  if not exists (select 1 from public.goals where owner_id = v_user and month = v_month and dropped_from is null) then
    insert into public.goals (space_id, owner_id, month, pillar, title, why, target_value, target_unit)
    values (v_space, v_user, v_month, 'faith', 'Pray all five on time', 'Salah first', 150, 'prayers on time')
    returning id into v_goal;
    insert into public.tasks (space_id, owner_id, goal_id, title, anchor, at_time, must, effective_from) values
      (v_space, v_user, v_goal, 'Pray Fajr on time', 'at_time', '05:20', true, v_today),
      (v_space, v_user, v_goal, 'Read 2 pages of Qur''an', 'after_fajr', null, false, v_today),
      (v_space, v_user, v_goal, 'Walk 6,000 steps', 'evening', null, false, v_today);
  end if;

  -- D-14: the built-in five (Dec-36) start the day after joining (Dec-37); a new per-PR test member
  -- gets them from today, like its own actions, so the salah e2e runs on its first day. Staging only.
  if to_regprocedure('private.ensure_built_in_salah(uuid,uuid)') is not null then
    execute 'select private.ensure_built_in_salah($1, $2)' using v_space, v_user;
    execute 'update public.tasks set effective_from = $3
              where space_id = $1 and owner_id = $2 and builtin is not null and effective_to is null and effective_from > $3'
      using v_space, v_user, v_today;
  end if;
  -- The engine closes the test member's untouched days as missed; settle anything they owe so
  -- ticking isn't blocked during the run (D-05). Staging only.
  if to_regclass('public.miss_items') is not null then
    execute 'update public.miss_items set status = ''confirmed'', confirmed_at = now()
              where owner_id = $1 and status in (''open'', ''submitted'')' using v_user;
  end if;

  -- D-11: the test member has finished the first 10 days (covenant and consent included).
  if to_regclass('public.onboarding') is not null then
    execute 'insert into public.onboarding (space_id, user_id, step, completed_at) values ($1, $2, 6, now())
              on conflict (space_id, user_id) do update set step = 6, completed_at = coalesce(onboarding.completed_at, now())'
      using v_space, v_user;
    execute 'insert into public.covenant_acceptances (space_id, user_id, version) values ($1, $2, private.covenant_version())
              on conflict do nothing' using v_space, v_user;
  end if;
end $$;
commit;
select 'Test member profile, membership and goal ready' as done;
