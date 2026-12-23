-- AUD2-14: the 1,000-member load test. Run it with scripts/load/run.sh on a THROWAWAY local Postgres only;
-- it refuses any database that holds a real Space. Everything is synthetic (load-*@example.test) and rolls back.
--
-- One Space (Africa/Lagos, closing at 23:00, 80% standard), 1,000 members in 100 families of 10, each with a goal of
-- three daily actions and a monthly card renewal due today. Then the three jobs the audit names, timed one call at a
-- time as pg_cron and the payments Worker call them:
--   1. reminder queueing (private.queue_due_notifications, every 15 minutes), at 21:05 and 22:05;
--   2. the 11pm day close (private.close_due_days, every minute, up to 200 days a call);
--   3. renewal claims (public.claim_renewals, the Worker asks for 20 a minute).
-- Then a page, not a job, with a month of history behind it (about 250,000 ticks):
--   4. TODAY-COST: opening Today (public.my_day) and the family page (public.family_space), as 100 different members.
--      It stops with an error if the middle one takes longer than its limit, so run it on a machine doing nothing else.
\set ON_ERROR_STOP on
\pset pager off
\timing off

do $$ begin
  if exists (select 1 from public.spaces where slug = 'wmt')
     and exists (select 1 from public.memberships m join public.spaces s on s.id = m.space_id where s.slug = 'wmt' and m.status = 'active') then
    raise exception 'This database has WMT''s members in it. The load test runs only on a throwaway local database.';
  end if;
end $$;

begin;
-- The rules' clock: Wednesday 10 March 2027, 19:00 in Lagos, while the members tick.
select set_config('wmt.test_now', '2027-03-10 18:00+00', true) \g /dev/null
create temporary table load_times (step text, calls integer, rows_done integer, ms numeric, max_call_ms numeric, locks integer);

-- The Space ---------------------------------------------------------------------------------------------------------
insert into public.spaces (id, slug, name) values ('10ad0000-0000-4000-8000-000000000001', 'load-1000', 'Load 1000');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone, lock_time, daily_standard_pct, module_community)
values ('10ad0000-0000-4000-8000-000000000001', 'Africa/Lagos', false, '23:00', 80, true);
insert into public.member_plans (id, space_id, name, amount_kobo, currency, interval_months, trial_days, active)
values ('10ad0000-0000-4000-8000-000000000002', '10ad0000-0000-4000-8000-000000000001', 'Load monthly', 500000, 'NGN', 1, 0, true);

-- 1,000 members (n = 1 … 1000), the first one the owner. They joined this morning, so the close has today to close
-- for each (in a steady week, earlier days are already closed) ---------------------------------------------------------------
create temporary table load_people as
select n, ('10ad0000-0000-4000-8001-' || lpad(n::text, 12, '0'))::uuid as id from generate_series(1, 1000) n;

do $$
declare t0 timestamptz := clock_timestamp();
begin
  insert into auth.users (id, email) select id, 'load-' || n || '@example.test' from load_people;
  update public.profiles p set first_name = 'Load ' || l.n, time_zone = 'Africa/Lagos' from load_people l where p.id = l.id;
  insert into public.memberships (space_id, user_id, role, status, created_at)
  select '10ad0000-0000-4000-8000-000000000001', id, (case when n = 1 then 'owner' else 'member' end)::public.space_role, 'active', '2027-03-10 05:00+00'
    from load_people;

  -- 100 families of 10.
  insert into public.buddy_families (id, space_id, name)
  select ('10ad0000-0000-4000-8002-' || lpad(f::text, 12, '0'))::uuid, '10ad0000-0000-4000-8000-000000000001', 'Load family ' || f
    from generate_series(1, 100) f;
  insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
  select '10ad0000-0000-4000-8000-000000000001', ('10ad0000-0000-4000-8002-' || lpad((((n - 1) / 10) + 1)::text, 12, '0'))::uuid, id, '2027-02-01'
    from load_people;

  -- A March goal with three daily actions each.
  insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
  select ('10ad0000-0000-4000-8003-' || lpad(n::text, 12, '0'))::uuid, '10ad0000-0000-4000-8000-000000000001', id,
         '2027-03-01', 'faith', 'Pray on time', 90, 'prayers'
    from load_people;
  insert into public.tasks (space_id, owner_id, goal_id, title, effective_from)
  select '10ad0000-0000-4000-8000-000000000001', l.id, ('10ad0000-0000-4000-8003-' || lpad(l.n::text, 12, '0'))::uuid, 'Action ' || a, '2027-03-01'
    from load_people l, generate_series(1, 3) a;

  -- Today, Wednesday 10 March: 70% tick all three, 20% tick one, 10% tick none.
  insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select t.space_id, t.id, t.owner_id, '2027-03-10', true, '2027-03-10 18:00+00', gen_random_uuid()
    from public.tasks t join load_people l on l.id = t.owner_id
   where t.space_id = '10ad0000-0000-4000-8000-000000000001'
     and (l.n % 10 < 7 or (l.n % 10 < 9 and t.title = 'Action 1'));

  -- A saved card and a monthly renewal due today, for everyone but the owner.
  insert into public.billing_customers (id, space_id, user_id, email)
  select ('10ad0000-0000-4000-8004-' || lpad(n::text, 12, '0'))::uuid, '10ad0000-0000-4000-8000-000000000001', id, 'load-' || n || '@example.test'
    from load_people where n > 1;
  insert into public.payment_methods (id, space_id, customer_id, authorization_code, channel, reusable, is_default)
  select ('10ad0000-0000-4000-8005-' || lpad(n::text, 12, '0'))::uuid, '10ad0000-0000-4000-8000-000000000001',
         ('10ad0000-0000-4000-8004-' || lpad(n::text, 12, '0'))::uuid, 'AUTH_load_' || n, 'card', true, true
    from load_people where n > 1;
  insert into public.subscriptions (space_id, user_id, plan_id, payment_method_id, status, current_period_start, current_period_end, next_charge_at)
  select '10ad0000-0000-4000-8000-000000000001', id, '10ad0000-0000-4000-8000-000000000002',
         ('10ad0000-0000-4000-8005-' || lpad(n::text, 12, '0'))::uuid, 'active', '2027-02-10 08:00+00', '2027-03-10 08:00+00', '2027-03-10 08:00+00'
    from load_people where n > 1;
  insert into load_times values ('seed: 1,000 members, 100 families, 3,000 actions, 999 renewals', 1, 1000,
    round(extract(epoch from clock_timestamp() - t0) * 1000), null, null);
end $$;

-- One timed call of a job, as pg_cron makes it: how long, how many rows, and the locks it held at the end. ------------
-- Locks: the ones this call added. The whole test is one transaction (so it can roll back), and a lock taken earlier is
-- still held, so the count before the call is taken off.
create function pg_temp.timed(p_sql text, out ms numeric, out result integer, out locks integer) language plpgsql as $$
declare t0 timestamptz; v_before integer;
begin
  select count(*) into v_before from pg_locks where pid = pg_backend_pid();
  t0 := clock_timestamp();
  execute p_sql into result;
  ms := round(extract(epoch from clock_timestamp() - t0) * 1000, 1);
  select count(*) - v_before into locks from pg_locks where pid = pg_backend_pid();
end $$;

-- 1. Reminder queueing, as pg_cron runs it: at :05, :20, :35 and :50, from 21:05 to 22:50 Lagos (8 runs). Each run
--    checks up to 500 members (AP-08's producer_page), so 1,000 members are each checked twice an hour.
do $$
declare v_ts timestamptz; t record; v_total numeric := 0; v_max numeric := 0; v_locks integer := 0; v_rows integer := 0;
begin
  for v_ts in select generate_series('2027-03-10 20:05+00'::timestamptz, '2027-03-10 21:50+00', interval '15 minutes') loop
    perform set_config('wmt.test_now', v_ts::text, true);
    select * into t from pg_temp.timed('select private.queue_due_notifications()');
    v_total := v_total + t.ms; v_max := greatest(v_max, t.ms); v_locks := greatest(v_locks, t.locks); v_rows := v_rows + coalesce(t.result, 0);
  end loop;
  insert into load_times values ('reminders queued (21:05 to 22:50, every 15 minutes)', 8, v_rows, v_total, v_max, v_locks);
end $$;

-- 2. The 11pm close: pg_cron calls close_due_days once a minute until nothing is left -------------------------------
do $$
declare t record; v_calls integer := 0; v_total numeric := 0; v_max numeric := 0; v_locks integer := 0; v_rows integer := 0;
begin
  perform set_config('wmt.test_now', '2027-03-10 22:01+00', true);   -- 23:01 in Lagos
  loop
    select * into t from pg_temp.timed('select private.close_due_days()');
    v_calls := v_calls + 1; v_total := v_total + t.ms; v_max := greatest(v_max, t.ms); v_locks := greatest(v_locks, t.locks);
    v_rows := v_rows + coalesce(t.result, 0);
    exit when coalesce(t.result, 0) = 0 or v_calls >= 50;
  end loop;
  insert into load_times values ('day close at 23:01 (one call a minute)', v_calls, v_rows, v_total, v_max, v_locks);
end $$;

-- 3. Renewal claims: the Worker asks for 20 a minute ----------------------------------------------------------------
do $$
declare t record; v_calls integer := 0; v_total numeric := 0; v_max numeric := 0; v_locks integer := 0; v_rows integer := 0;
begin
  perform set_config('wmt.test_now', '2027-03-10 09:00+00', true);
  loop
    select * into t from pg_temp.timed('select count(*)::integer from public.claim_renewals(20)');
    v_calls := v_calls + 1; v_total := v_total + t.ms; v_max := greatest(v_max, t.ms); v_locks := greatest(v_locks, t.locks);
    v_rows := v_rows + coalesce(t.result, 0);
    exit when coalesce(t.result, 0) = 0 or v_calls >= 100;
  end loop;
  insert into load_times values ('renewal claims (20 a call)', v_calls, v_rows, v_total, v_max, v_locks);
end $$;

-- What happened, and how big it all is --------------------------------------------------------------------------------
\echo
\echo '=== Timings (one local Postgres 16, no other load) ==='
select step, calls, rows_done as rows, ms as total_ms, max_call_ms, locks as max_new_locks_in_a_call from load_times;

\echo '=== Day results for 10 March ==='
select status, count(*) from public.day_results where space_id = '10ad0000-0000-4000-8000-000000000001' and day = '2027-03-10' group by 1 order by 1;

\echo '=== What the close and the claims made ==='
select 'notifications queued' as what, count(*) from public.notifications where space_id = '10ad0000-0000-4000-8000-000000000001'
union all select 'missed-day items', count(*) from public.miss_items where space_id = '10ad0000-0000-4000-8000-000000000001'
union all select 'pending renewal payments', count(*) from public.payments where space_id = '10ad0000-0000-4000-8000-000000000001' and status = 'pending';

\echo '=== Size of the busiest tables with these rows in (inside this transaction) ==='
select relname as table, pg_size_pretty(pg_total_relation_size(relid)) as size
  from pg_catalog.pg_statio_user_tables where schemaname = 'public'
 order by pg_total_relation_size(relid) desc limit 8;
select pg_size_pretty(pg_database_size(current_database())) as whole_database;

-- 4. Opening Today and the family page, a month in ------------------------------------------------------------------
-- Last, so its history doesn't count in the results and sizes above.
do $$
declare
  v_space constant uuid := '10ad0000-0000-4000-8000-000000000001';
  l record; t0 timestamptz; v_ms numeric; v_day numeric[] := '{}'; v_family numeric[] := '{}'; v_ticks bigint;
begin
  perform set_config('wmt.test_now', '2027-03-10 18:00+00', true);
  set local session_replication_role = replica;
  -- Five more actions each (eight in all), and every one ticked on each of the 31 days before today.
  insert into public.tasks (space_id, owner_id, goal_id, title, effective_from, amount)
  select v_space, p.id, ('10ad0000-0000-4000-8003-' || lpad(p.n::text, 12, '0'))::uuid, 'Action ' || a, '2027-02-01', 1
    from load_people p, generate_series(4, 8) a;
  insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select t.space_id, t.id, t.owner_id, d::date, true, d, gen_random_uuid()
    from public.tasks t, generate_series('2027-02-07'::timestamptz, '2027-03-09', interval '1 day') d where t.space_id = v_space;
  set local session_replication_role = origin;
  analyze public.tasks; analyze public.task_days; analyze public.buddy_family_members; analyze public.memberships;
  select count(*) into v_ticks from public.task_days where space_id = v_space;

  for l in select id from load_people where n % 10 = 3 order by n loop
    perform set_config('request.jwt.claim.sub', l.id::text, true), set_config('request.jwt.claims', json_build_object('sub', l.id, 'role', 'authenticated')::text, true);
    t0 := clock_timestamp(); perform public.my_day(v_space); v_day := v_day || extract(epoch from clock_timestamp() - t0) * 1000;
    t0 := clock_timestamp(); perform public.family_space(v_space); v_family := v_family || extract(epoch from clock_timestamp() - t0) * 1000;
  end loop;
  perform set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true);
  create temporary table page_times (page text, members integer, ticks bigint, middle_ms numeric, slowest_ms numeric, limit_ms numeric) on commit drop;
  insert into page_times
  select x.page, cardinality(x.ms), v_ticks, round((select percentile_cont(0.5) within group (order by m) from unnest(x.ms) m)::numeric, 1),
         round((select max(m) from unnest(x.ms) m), 1), x.lim
    from (values ('Today (my_day)', v_day, 100), ('Family page (family_space)', v_family, 150)) x(page, ms, lim);
end $$;
\echo
\echo '=== Opening a page, 1,000 members and a month of ticks ==='
select * from page_times;
do $$ begin
  if exists (select 1 from page_times where middle_ms > limit_ms) then
    raise exception 'A page is over its limit: %', (select string_agg(page || ' ' || middle_ms || ' ms, limit ' || limit_ms, '; ') from page_times where middle_ms > limit_ms);
  end if;
end $$;

rollback;
