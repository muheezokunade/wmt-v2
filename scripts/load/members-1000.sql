-- AUD2-14 (re-audit 18 Dec, "Free-plan ceilings: no 1,000-member load test"): one WMT day for N members, on a
-- disposable local database, timed step by step. Run with scripts/load/members-1000.sh (it refuses any remote host).
-- Everything happens in one transaction that is rolled back at the end: nothing is kept, nothing is sent.
--
-- The day (Lagos, so the lock is 23:00 = 22:00Z), on 10 March 2027:
-- Members join that morning, so each has exactly one day to close.
--   21:00  members tick: 60% all 5 actions, 25% 4 of 5 (80%, met), 15% nothing (missed)
--   22:05, 22:20, 22:35, 22:50  the reminder queue (one-hour-to-the-lock reminders for anyone under 80%)
--   23:00  the lock; the day-close job then runs once a minute until every day is closed
--   next day 10:00  renewal reminders (all N renew within 36 hours); 11 March 09:00  all N renewals fall due
-- Each member has a reusable card, so every renewal is a card charge. No buddies or families (see the report).
\set ON_ERROR_STOP on
\pset footer off
begin;
set local search_path = extensions, public;
create temp table timing (step text, ms numeric, rows_done bigint, note text) on commit drop;

-- Setup ------------------------------------------------------------------------------------------------------
do $$ begin perform set_config('wmt.test_now', '2027-03-10 05:00+00', true); end $$;
insert into public.spaces (id, slug, name) values ('10ad0000-0000-4000-8000-000000000001', 'load-1000', 'AUD2-14 load test');
insert into public.space_settings (space_id, miss_pledge_kobo, slept_off, daily_standard_pct)
values ('10ad0000-0000-4000-8000-000000000001', 500000, true, 80)
on conflict (space_id) do update set miss_pledge_kobo = 500000, slept_off = true, daily_standard_pct = 80;
insert into public.member_plans (id, space_id, name, amount_kobo)
values ('10ad0000-0000-4000-8000-000000000002', '10ad0000-0000-4000-8000-000000000001', 'Monthly', 500000);

do $$
declare t0 timestamptz := clock_timestamp(); n int := current_setting('load.members')::int;
begin
  insert into auth.users (id, email)
  select ('10ad' || lpad(to_hex(i), 4, '0') || '-0000-4000-8000-' || lpad(to_hex(i), 12, '0'))::uuid, 'load-' || i || '@example.test'
    from generate_series(1, n) i;
  update public.profiles set time_zone = 'Africa/Lagos' where id::text like '10ad%';
  insert into public.memberships (space_id, user_id, role, created_at)
  select '10ad0000-0000-4000-8000-000000000001', id, 'member', '2027-03-10 05:00+00' from auth.users where id::text like '10ad%-0000-4000-8000-%';
  insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
  select gen_random_uuid(), '10ad0000-0000-4000-8000-000000000001', id, '2027-03-01', 'faith', 'Salah', 150, 'prayers'
    from auth.users where id::text like '10ad%-0000-4000-8000-%';
  insert into public.tasks (space_id, owner_id, goal_id, title, must, effective_from)
  select g.space_id, g.owner_id, g.id, 'Action ' || k, false, '2027-03-10'
    from public.goals g, generate_series(1, 5) k where g.space_id = '10ad0000-0000-4000-8000-000000000001';
  insert into public.billing_customers (space_id, user_id, email)
  select '10ad0000-0000-4000-8000-000000000001', id, email from auth.users where id::text like '10ad%-0000-4000-8000-%';
  insert into public.payment_methods (space_id, customer_id, authorization_code, reusable, is_default, last4)
  select space_id, id, 'AUTH_load_' || user_id, true, true, '4081' from public.billing_customers where space_id = '10ad0000-0000-4000-8000-000000000001';
  insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at, payment_method_id)
  select c.space_id, c.user_id, '10ad0000-0000-4000-8000-000000000002', 'active', '2027-02-11 09:00+00', '2027-03-11 09:00+00', '2027-03-11 09:00+00', m.id
    from public.billing_customers c join public.payment_methods m on m.customer_id = c.id
   where c.space_id = '10ad0000-0000-4000-8000-000000000001';
  insert into timing values ('setup: members, 5 actions each, cards, subscriptions', extract(epoch from clock_timestamp() - t0) * 1000, n, null);
end $$;

-- 21:00 Lagos: ticking ------------------------------------------------------------------------------------------
do $$ begin perform set_config('wmt.test_now', '2027-03-10 20:00+00', true); end $$;
do $$
declare t0 timestamptz := clock_timestamp(); r record; k int := 0; slow numeric := 0; d numeric; t1 timestamptz;
begin
  for r in
    select t.id, t.owner_id, row_number() over (partition by t.owner_id order by t.title) as nth,
           (('x' || substr(replace(t.owner_id::text, '-', ''), 29, 4))::bit(16)::int % 20) as bucket
      from public.tasks t where t.space_id = '10ad0000-0000-4000-8000-000000000001'
  loop
    continue when r.bucket >= 17;                      -- 15%: tick nothing
    continue when r.bucket >= 12 and r.nth = 5;        -- 25%: 4 of 5
    perform set_config('request.jwt.claims', json_build_object('sub', r.owner_id, 'role', 'authenticated')::text, true);
    t1 := clock_timestamp();
    perform public.set_task_done(r.id, '2027-03-10', true, gen_random_uuid(), null);
    d := extract(epoch from clock_timestamp() - t1) * 1000; slow := greatest(slow, d); k := k + 1;
  end loop;
  perform set_config('request.jwt.claims', '', true);
  insert into timing values ('ticks (set_task_done, one at a time)', extract(epoch from clock_timestamp() - t0) * 1000, k,
    'slowest single tick ' || round(slow, 1) || ' ms');
end $$;

-- 22:00 to 23:00 Lagos: the reminder queue, at its real times (:05, :20, :35, :50). Each run takes the next page of
-- up to 500 members (AP-08, private.producer_page), so a member is checked once every 500/N of a run.
do $$
declare t0 timestamptz; q int; m int; under int;
begin
  foreach m in array array[5, 20, 35, 50] loop
    perform set_config('wmt.test_now', ('2027-03-10 21:00+00'::timestamptz + make_interval(mins => m))::text, true);
    t0 := clock_timestamp();
    q := private.queue_due_notifications();
    insert into timing values ('queue_due_notifications at 22:' || lpad(m::text, 2, '0'), extract(epoch from clock_timestamp() - t0) * 1000, q, null);
  end loop;
  select count(distinct t.owner_id) into under from public.tasks t where t.space_id = '10ad0000-0000-4000-8000-000000000001'
     and (select count(*) from public.task_days d join public.tasks x on x.id = d.task_id
           where x.owner_id = t.owner_id and d.day = '2027-03-10' and d.done) * 100 < 80 * 5;
  insert into timing select 'one-hour-to-the-lock reminders', null, count(*),
    'for ' || under || ' members under 80%; the last one queued at ' || coalesce(to_char(max(created_at_rules) at time zone 'Africa/Lagos', 'HH24:MI'), '-') || ' Lagos'
    from (select n.user_id, min(n.send_after) as created_at_rules from public.notifications n
           where n.space_id = '10ad0000-0000-4000-8000-000000000001' and n.kind = 'last_call' group by n.user_id) x;
end $$;

-- 23:00 Lagos: the lock; the day close runs once a minute -----------------------------------------------------
do $$
declare t0 timestamptz; closed int; minute int := 0; total int := 0; worst numeric := 0; d numeric;
begin
  loop
    minute := minute + 1;
    perform set_config('wmt.test_now', ('2027-03-10 22:00+00'::timestamptz + make_interval(mins => minute))::text, true);
    t0 := clock_timestamp();
    closed := private.close_due_days();
    d := extract(epoch from clock_timestamp() - t0) * 1000; worst := greatest(worst, d);
    insert into timing values ('close_due_days, run at 23:' || lpad(minute::text, 2, '0'), d, closed, null);
    total := total + closed;
    exit when closed = 0 or minute >= 30;
  end loop;
  insert into timing values ('day close: all runs', null, total, (minute - 1) || ' one-minute runs with work; longest run ' || round(worst) || ' ms');
end $$;

-- Next day 10:00 Lagos: renewal reminders; 11 March 09:00Z: renewals ------------------------------------------
do $$ begin perform set_config('wmt.test_now', '2027-03-10 09:00+00', true); end $$;
do $$
declare t0 timestamptz := clock_timestamp(); q int;
begin
  q := private.renewal_reminders();
  insert into timing values ('renewal_reminders (one run, all due within 36 h)', extract(epoch from clock_timestamp() - t0) * 1000, q, null);
end $$;
do $$ begin perform set_config('wmt.test_now', '2027-03-11 09:01+00', true); end $$;
do $$
declare t0 timestamptz; got int; runs int := 0; total int := 0; worst numeric := 0; d numeric;
begin
  -- The payments Worker claims RENEWALS_BATCH_SIZE (default 20) a run, once a minute.
  loop
    runs := runs + 1;
    t0 := clock_timestamp();
    select count(*) into got from public.claim_renewals(20);
    d := extract(epoch from clock_timestamp() - t0) * 1000; worst := greatest(worst, d);
    total := total + got;
    exit when got = 0 or runs >= 200;
  end loop;
  insert into timing values ('claim_renewals(20), repeated until none left', null, total,
    (runs - 1) || ' runs (one a minute: ' || (runs - 1) || ' minutes); longest claim ' || round(worst, 1) || ' ms');
end $$;

-- Rows one day adds -------------------------------------------------------------------------------------------
insert into timing select 'rows written: ' || x.what, null, x.n, null from (values
  ('day_results', (select count(*) from public.day_results where space_id = '10ad0000-0000-4000-8000-000000000001')),
  ('miss_items (notes and pledges owed)', (select count(*) from public.miss_items where space_id = '10ad0000-0000-4000-8000-000000000001')),
  ('notifications queued', (select count(*) from public.notifications where space_id = '10ad0000-0000-4000-8000-000000000001')),
  ('payments opened by renewals', (select count(*) from public.payments where space_id = '10ad0000-0000-4000-8000-000000000001'))
) x(what, n);
select (select count(*) from public.day_results where space_id = '10ad0000-0000-4000-8000-000000000001' and status = 'missed') as missed,
       (select count(*) from public.day_results where space_id = '10ad0000-0000-4000-8000-000000000001' and status in ('met', 'perfect')) as counted \gset

\echo '| Step | Time | Rows | Note |'
\echo '|---|---:|---:|---|'
select '| ' || step || ' | ' || coalesce(round(ms)::text || ' ms', '') || ' | ' || coalesce(rows_done::text, '') || ' | ' || coalesce(note, '') || ' |'
  from timing order by ctid;
\echo
select 'Days closed: ' || :counted || ' counted, ' || :missed || ' missed.';
rollback;
