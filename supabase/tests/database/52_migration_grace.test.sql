-- MG-01: pardons, comeback plans and support plans move. A day the old app pardoned closes as
-- 'pardoned' in v2 (the pardon goes in before history is closed); the old outcome comes with it
-- (granted at a strict majority of its reviewers, rejected, or still open); votes move for history;
-- a comeback plan still running lands on that month's actions; an active PIP plan becomes a
-- support plan with its lead as mentor. Running it twice changes nothing.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(9);
-- The restore test runs this on a copy of a live group too: only this test's old records count. Rolls back.
do $$ declare t regclass; begin
  for t in select oid from pg_class where relnamespace = 'migration'::regnamespace and relkind = 'r' loop
    execute format('truncate %s cascade', t);
  end loop;
end $$;

select set_config('wmt.test_now', '2026-12-04 09:00+00', true);
insert into auth.users (id, email) values
  ('a5200000-0000-4000-8000-0000000000e1', 'grace-amina@example.test'),
  ('a5200000-0000-4000-8000-0000000000e2', 'grace-halimah@example.test'),
  ('a5200000-0000-4000-8000-0000000000e3', 'grace-zainab@example.test');
insert into migration.old_users (id, email, is_active, is_admin, created_at) values
  ('b5200000-0000-4000-8000-000000000001', 'grace-amina@example.test', true, false, '2026-03-01'),
  ('b5200000-0000-4000-8000-000000000002', 'grace-halimah@example.test', true, false, '2026-03-01'),
  ('b5200000-0000-4000-8000-000000000003', 'grace-zainab@example.test', true, false, '2026-03-01');
insert into migration.old_goals (id, user_id, pillar, text, schedule, start_date, end_date, non_negotiable) values
  ('b5200000-0000-4000-8000-0000000000c1', 'b5200000-0000-4000-8000-000000000001', 'Health', 'Walk 20 minutes', '{}', '2026-11-20', null, false);
insert into migration.old_checkins (id, goal_id, user_id, date, completed, updated_at) values
  ('b5200000-0000-4000-8000-0000000000d1', 'b5200000-0000-4000-8000-0000000000c1', 'b5200000-0000-4000-8000-000000000001', '2026-11-24', true, '2026-11-24 17:00+00'),
  ('b5200000-0000-4000-8000-0000000000d2', 'b5200000-0000-4000-8000-0000000000c1', 'b5200000-0000-4000-8000-000000000001', '2026-11-25', false, '2026-11-25 17:00+00'),
  ('b5200000-0000-4000-8000-0000000000d3', 'b5200000-0000-4000-8000-0000000000c1', 'b5200000-0000-4000-8000-000000000001', '2026-11-26', false, '2026-11-26 17:00+00');
-- 25 Nov: pardoned (2 of 3 reviewers said yes). 26 Nov: rejected. 2 Dec: still open.
insert into migration.old_pardon_requests (id, user_id, date, reason, requested_by, sponsor_user_id, decision_processed_at, created_at) values
  ('b5200000-0000-4000-8000-0000000000a1', 'b5200000-0000-4000-8000-000000000001', '2026-11-25', 'Ill', null, 'b5200000-0000-4000-8000-000000000002', '2026-11-26 10:00+00', '2026-11-25 23:30+00'),
  ('b5200000-0000-4000-8000-0000000000a2', 'b5200000-0000-4000-8000-000000000001', '2026-11-26', 'Busy', null, null, '2026-11-27 10:00+00', '2026-11-26 23:30+00'),
  ('b5200000-0000-4000-8000-0000000000a3', 'b5200000-0000-4000-8000-000000000001', '2026-12-02', 'Travel', null, null, null, '2026-12-02 23:30+00');
insert into migration.old_pardon_reviewers (request_id, user_id) values
  ('b5200000-0000-4000-8000-0000000000a1', 'b5200000-0000-4000-8000-000000000002'),
  ('b5200000-0000-4000-8000-0000000000a1', 'b5200000-0000-4000-8000-000000000003'),
  ('b5200000-0000-4000-8000-0000000000a1', 'b5200000-0000-4000-8000-0000000000ff'),
  ('b5200000-0000-4000-8000-0000000000a2', 'b5200000-0000-4000-8000-000000000002');
insert into migration.old_pardon_votes (request_id, user_id, vote) values
  ('b5200000-0000-4000-8000-0000000000a1', 'b5200000-0000-4000-8000-000000000002', 'yes'),
  ('b5200000-0000-4000-8000-0000000000a1', 'b5200000-0000-4000-8000-000000000003', 'yes'),
  ('b5200000-0000-4000-8000-0000000000a2', 'b5200000-0000-4000-8000-000000000002', 'no');
insert into migration.old_comeback_plans (id, user_id, goal_ids, starts_on, ends_on, status) values
  ('b5200000-0000-4000-8000-0000000000f1', 'b5200000-0000-4000-8000-000000000001', '{b5200000-0000-4000-8000-0000000000c1}', '2026-12-03', '2026-12-05', 'active'),
  ('b5200000-0000-4000-8000-0000000000f2', 'b5200000-0000-4000-8000-000000000001', '{b5200000-0000-4000-8000-0000000000c1}', '2026-11-20', '2026-11-22', 'active');
insert into migration.old_pip_plans (id, member_id, start_date, assigned_lead_id, status, created_at) values
  ('b5200000-0000-4000-8000-0000000000b1', 'b5200000-0000-4000-8000-000000000001', '2026-11-01', 'b5200000-0000-4000-8000-000000000003', 'active', '2026-11-01'),
  ('b5200000-0000-4000-8000-0000000000b2', 'b5200000-0000-4000-8000-000000000002', '2026-09-01', null, 'graduated', '2026-09-01');

select migration.run();
select is((migration.run_history() ->> 'pardons')::int, 3, 'three pardon requests move');
select results_eq(
  $$ select day, status from public.pardon_requests where member_id = 'a5200000-0000-4000-8000-0000000000e1' order by day $$,
  $$ values ('2026-11-25'::date, 'granted'), ('2026-11-26'::date, 'rejected'), ('2026-12-02'::date, 'open') $$,
  'with the old outcome: granted at 2 of 3 yes, rejected, still open');
select is((select status from public.day_results where user_id = 'a5200000-0000-4000-8000-0000000000e1' and day = '2026-11-25'), 'pardoned',
  'the pardoned day closes as pardoned, not missed');
select is((select status from public.day_results where user_id = 'a5200000-0000-4000-8000-0000000000e1' and day = '2026-11-26'), 'missed',
  'the rejected one stays missed');
select is((select count(*)::int from public.pardon_votes v join public.pardon_requests p on p.id = v.request_id
            where p.member_id = 'a5200000-0000-4000-8000-0000000000e1'), 3, 'the votes move (a reviewer with no v2 account had none)');
select is((select requested_by from public.pardon_requests where member_id = 'a5200000-0000-4000-8000-0000000000e1' and day = '2026-11-25'),
  'a5200000-0000-4000-8000-0000000000e2'::uuid, 'the sponsor stood in');
select results_eq(
  $$ select start_day, cardinality(task_ids) from public.comeback_plans where user_id = 'a5200000-0000-4000-8000-0000000000e1' $$,
  $$ values ('2026-12-03'::date, 1) $$, 'the comeback plan still running moves, on December''s action; a finished one doesn''t');
select results_eq(
  $$ select user_id, mentor_id, started_on from public.support_plans
      where user_id in ('a5200000-0000-4000-8000-0000000000e1', 'a5200000-0000-4000-8000-0000000000e2') $$,
  $$ values ('a5200000-0000-4000-8000-0000000000e1'::uuid, 'a5200000-0000-4000-8000-0000000000e3'::uuid, '2026-11-01'::date) $$,
  'the active PIP plan becomes a support plan with its lead as mentor; a graduated one doesn''t');
select results_eq(
  $$ select (j ->> 'pardons')::int, (j ->> 'pardon_votes')::int, (j ->> 'comeback_plans')::int, (j ->> 'support_plans')::int
       from (select migration.run_history() j) x $$,
  $$ values (0, 0, 0, 0) $$, 'a second run moves nothing new');

select * from finish();
rollback;
