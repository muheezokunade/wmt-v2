-- MG-01/MG-02 follow-up: every old check-in of a moved member is moved, or reported in
-- migration.issues with its reason, so old = moved + not moved and nothing is unexplained.
-- Amina has one check-in for each reason, plus two that move.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(5);
-- The restore test runs this on a copy of a live group too: only this test's old records count. Rolls back.
do $$ declare t regclass; begin
  for t in select oid from pg_class where relnamespace = 'migration'::regnamespace and relkind = 'r' loop
    execute format('truncate %s cascade', t);
  end loop;
end $$;

select set_config('wmt.test_now', '2026-12-04 09:00+00', true);
insert into auth.users (id, email) values ('a4600000-0000-4000-8000-0000000000e1', 'gap-amina@example.test');
insert into migration.old_users (id, email, is_active, is_admin, created_at) values
  ('b4600000-0000-4000-8000-000000000001', 'gap-amina@example.test', true, false, '2026-03-01');
insert into migration.old_goals (id, user_id, pillar, text, schedule, start_date, end_date, non_negotiable) values
  ('b4600000-0000-4000-8000-0000000000c1', 'b4600000-0000-4000-8000-000000000001', 'Faith', 'Read 2 pages of Qur''an', '{}', '2026-10-15', null, false),
  ('b4600000-0000-4000-8000-0000000000c2', 'b4600000-0000-4000-8000-000000000001', 'Health', 'Walk 20 minutes', '{}', '2026-11-01', '2026-11-30', false),
  ('b4600000-0000-4000-8000-0000000000c3', 'b4600000-0000-4000-8000-000000000001', 'Faith', 'Pray Fajr on time', '{}', '2026-11-01', null, true),
  ('b4600000-0000-4000-8000-0000000000c4', 'b4600000-0000-4000-8000-000000000001', 'Family', 'Call my mother', '{}', '2026-11-01', null, false);
insert into migration.old_checkins (id, goal_id, user_id, date, completed, updated_at) values
  -- moved
  ('b4600000-0000-4000-8000-0000000000d1', 'b4600000-0000-4000-8000-0000000000c1', 'b4600000-0000-4000-8000-000000000001', '2026-10-20', true, '2026-10-20 06:00+00'),
  ('b4600000-0000-4000-8000-0000000000d2', 'b4600000-0000-4000-8000-0000000000c2', 'b4600000-0000-4000-8000-000000000001', '2026-11-04', true, '2026-11-04 17:00+00'),
  -- future
  ('b4600000-0000-4000-8000-0000000000d3', 'b4600000-0000-4000-8000-0000000000c1', 'b4600000-0000-4000-8000-000000000001', '2026-12-06', true, null),
  -- prayer_builtin (this month, a prayer action)
  ('b4600000-0000-4000-8000-0000000000d4', 'b4600000-0000-4000-8000-0000000000c3', 'b4600000-0000-4000-8000-000000000001', '2026-12-01', true, null),
  -- no_goal (the goal isn't in the export)
  ('b4600000-0000-4000-8000-0000000000d5', 'b4600000-0000-4000-8000-0000000000cf', 'b4600000-0000-4000-8000-000000000001', '2026-11-05', true, null),
  -- unknown_pillar
  ('b4600000-0000-4000-8000-0000000000d6', 'b4600000-0000-4000-8000-0000000000c4', 'b4600000-0000-4000-8000-000000000001', '2026-11-06', true, null),
  -- outside_goal (October, before the walk goal started)
  ('b4600000-0000-4000-8000-0000000000d7', 'b4600000-0000-4000-8000-0000000000c2', 'b4600000-0000-4000-8000-000000000001', '2026-10-30', true, null),
  -- duplicate (a second check-in for the same action and day)
  ('b4600000-0000-4000-8000-0000000000d8', 'b4600000-0000-4000-8000-0000000000c1', 'b4600000-0000-4000-8000-000000000001', '2026-10-20', true, '2026-10-20 07:00+00');

select migration.run('gap-amina@example.test');

select is(migration.report_checkin_gaps(),
  '{"future": 1, "no_goal": 1, "duplicate": 1, "outside_goal": 1, "prayer_builtin": 1, "unknown_pillar": 1}'::jsonb,
  'each check-in not moved has its reason');
select results_eq(
  $$ select detail ->> 'reason', count(*)::int from migration.issues where kind = 'checkin_not_moved' group by 1 order by 1 $$,
  $$ values ('duplicate', 1), ('future', 1), ('no_goal', 1), ('outside_goal', 1), ('prayer_builtin', 1), ('unknown_pillar', 1) $$,
  'reported in migration.issues, one row per check-in, for an admin (of the two on 20 Oct, one moves)');
select is((select count(*)::int from public.task_days where owner_id = 'a4600000-0000-4000-8000-0000000000e1'), 2, 'two moved');
select is((select count(*)::int from migration.old_checkins where user_id = 'b4600000-0000-4000-8000-000000000001')
          - (select count(*)::int from public.task_days where owner_id = 'a4600000-0000-4000-8000-0000000000e1')
          - (select count(*)::int from migration.issues where kind = 'checkin_not_moved'), 0,
  'old = moved + not moved with a reason: nothing unexplained');
select migration.report_checkin_gaps();
select is((select count(*)::int from migration.issues where kind = 'checkin_not_moved'), 6, 'safe to run again');

select * from finish();
rollback;
