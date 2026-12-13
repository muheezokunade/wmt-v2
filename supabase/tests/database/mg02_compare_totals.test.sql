-- MG-02: the dry run's compare must FAIL when the move doesn't match the old app (members, coins,
-- belts, XP, check-ins), and must report current streaks old app vs v2. migration.compare_totals(scope)
-- returns one row per check; migration.assert_compare(scope) raises when a gated check is off.
-- Synthetic rows only; all rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(16);

select has_function('migration', 'compare_totals', array['uuid[]'], 'migration.compare_totals(scope) exists');
select has_function('migration', 'assert_compare', array['uuid[]'], 'migration.assert_compare(scope) exists');
select has_table('migration', 'old_streaks', 'migration.old_streaks holds the old app''s current streaks');

-- No XP from history (Dec-45): the streak trigger would otherwise award milestone XP.
select set_config('wmt.migrating', 'on', true);

-- Three old members, all moved.
insert into auth.users (id, email) values
  ('a9200000-0000-4000-8000-000000000001', 'mg02-amina@example.test'),
  ('a9200000-0000-4000-8000-000000000002', 'mg02-halimah@example.test'),
  ('a9200000-0000-4000-8000-000000000003', 'mg02-yusuf@example.test');
insert into migration.old_users (id, email, is_active, is_admin, created_at) values
  ('b9200000-0000-4000-8000-000000000001', 'mg02-amina@example.test', true, false, '2026-03-01'),
  ('b9200000-0000-4000-8000-000000000002', 'mg02-halimah@example.test', true, false, '2026-03-01'),
  ('b9200000-0000-4000-8000-000000000003', 'mg02-yusuf@example.test', true, false, '2026-03-01'),
  ('b9200000-0000-4000-8000-000000000004', 'mg02-nobody@example.test', true, false, '2026-03-01');
insert into migration.id_map (old_table, old_id, new_id) values
  ('users', 'b9200000-0000-4000-8000-000000000001', 'a9200000-0000-4000-8000-000000000001'),
  ('users', 'b9200000-0000-4000-8000-000000000002', 'a9200000-0000-4000-8000-000000000002'),
  ('users', 'b9200000-0000-4000-8000-000000000003', 'a9200000-0000-4000-8000-000000000003');

-- Coins: 80 in the old app, 80 in v2.
insert into migration.old_coin_transactions (id, user_id, amount, reason, ref_date) values
  ('c9200000-0000-4000-8000-000000000001', 'b9200000-0000-4000-8000-000000000001', 50, 'daily_80', '2026-11-01'),
  ('c9200000-0000-4000-8000-000000000002', 'b9200000-0000-4000-8000-000000000002', 30, 'daily_80', '2026-11-01');
insert into public.coin_ledger (space_id, user_id, amount, reason, key, day)
select s.id, x.u, x.a, 'daily_80', 'legacy:' || x.k, '2026-11-01'
  from public.spaces s,
       (values ('a9200000-0000-4000-8000-000000000001'::uuid, 50, 'c9200000-0000-4000-8000-000000000001'),
               ('a9200000-0000-4000-8000-000000000002'::uuid, 30, 'c9200000-0000-4000-8000-000000000002')) x(u, a, k)
 where s.slug = 'wmt';

-- Belts: Amina was Yellow in the old app and is Yellow in v2 (v2 gave her White itself with her stats row).
insert into migration.old_belt_history (id, user_id, to_belt, evaluation_date) values
  ('d9200000-0000-4000-8000-000000000001', 'b9200000-0000-4000-8000-000000000001', 'Yellow Belt', '2026-11-30');
insert into public.member_belts (space_id, user_id, belt, rank, xp_at, seen_at)
select s.id, 'a9200000-0000-4000-8000-000000000001', 'yellow', 1, 0, now() from public.spaces s where s.slug = 'wmt'
on conflict do nothing;

-- Streaks: the old app says Amina 5, Halimah 3; v2 has Amina 5, Halimah 4.
insert into migration.old_streaks (user_id, streak_days, as_of) values
  ('b9200000-0000-4000-8000-000000000001', 5, '2026-12-12'),
  ('b9200000-0000-4000-8000-000000000002', 3, '2026-12-12');
insert into public.member_stats (space_id, user_id, streak)
select s.id, x.u, x.n from public.spaces s,
       (values ('a9200000-0000-4000-8000-000000000001'::uuid, 5), ('a9200000-0000-4000-8000-000000000002'::uuid, 4),
               ('a9200000-0000-4000-8000-000000000003'::uuid, 0)) x(u, n)
 where s.slug = 'wmt'
on conflict (space_id, user_id) do update set streak = excluded.streak;

create temp table scope3 as
select array['b9200000-0000-4000-8000-000000000001', 'b9200000-0000-4000-8000-000000000002',
             'b9200000-0000-4000-8000-000000000003']::uuid[] as ids;

-- Everything matches: every gated check is ok, and the streaks are reported.
select results_eq(
  $$ select check_name, old_app, v2, ok from migration.compare_totals((select ids from scope3)) where gated order by lower(check_name) $$,
  $$ values ('belt changed at switch', 0::bigint, 0::bigint, true),
            ('check-ins unexplained', 0::bigint, 0::bigint, true),
            ('coins (sum)', 80::bigint, 80::bigint, true),
            ('members moved', 3::bigint, 3::bigint, true),
            ('XP after move above 0', 0::bigint, 0::bigint, true) $$,
  'a clean move: every gated check matches');
select results_eq(
  $$ select check_name, old_app, v2 from migration.compare_totals((select ids from scope3)) where not gated order by lower(check_name) $$,
  $$ values ('streak: same as the old app', 2::bigint, 1::bigint),
            ('streak: v2 higher', 0::bigint, 1::bigint),
            ('streak: v2 lower', 0::bigint, 0::bigint) $$,
  'streaks are reported: 2 members with an old streak, 1 the same, 1 higher in v2');
select lives_ok($$ select migration.assert_compare((select ids from scope3)) $$,
  'a clean move passes the gate (a streak difference is reported, not gated)');

-- A coin mismatch fails.
savepoint s;
insert into public.coin_ledger (space_id, user_id, amount, reason, key)
select id, 'a9200000-0000-4000-8000-000000000003', 10, 'test', 'mg02-extra' from public.spaces where slug = 'wmt';
select is((select ok from migration.compare_totals((select ids from scope3)) where check_name = 'coins (sum)'), false,
  'coins: 80 old, 90 v2 is not ok');
select throws_like($$ select migration.assert_compare((select ids from scope3)) $$, '%coins (sum)%',
  'the gate fails on a coin mismatch and names it');
rollback to savepoint s;

-- A member in scope who wasn't moved fails.
select is((select ok from migration.compare_totals(
            (select ids || 'b9200000-0000-4000-8000-000000000004'::uuid from scope3)) where check_name = 'members moved'), false,
  'members: 4 in scope, 3 moved is not ok');
select throws_like($$ select migration.assert_compare((select ids || 'b9200000-0000-4000-8000-000000000004'::uuid from scope3)) $$,
  '%members moved%', 'the gate fails when a member in scope was not moved');

-- A belt changed at the switch fails (Dec-45: everyone keeps their old belt).
savepoint s;
insert into public.member_belts (space_id, user_id, belt, rank, xp_at, seen_at)
select id, 'a9200000-0000-4000-8000-000000000002', 'green', 2, 0, now() from public.spaces where slug = 'wmt';
select is((select v2 from migration.compare_totals((select ids from scope3)) where check_name = 'belt changed at switch'), 1::bigint,
  'belts: Halimah White in the old app, Green in v2 counts as changed');
select throws_like($$ select migration.assert_compare((select ids from scope3)) $$, '%belt changed at switch%',
  'the gate fails on a changed belt');
rollback to savepoint s;

-- XP after the move fails (Dec-45: 0 XP).
savepoint s;
update public.member_stats set xp = 10
 where user_id = 'a9200000-0000-4000-8000-000000000003' and space_id = (select id from public.spaces where slug = 'wmt');
select throws_like($$ select migration.assert_compare((select ids from scope3)) $$, '%XP after move above 0%',
  'the gate fails when a moved member has XP');
rollback to savepoint s;

-- An old check-in neither moved nor reported fails.
savepoint s;
insert into migration.old_checkins (id, goal_id, user_id, date, completed, updated_at) values
  ('e9200000-0000-4000-8000-000000000001', 'f9200000-0000-4000-8000-000000000001', 'b9200000-0000-4000-8000-000000000001',
   '2026-11-02', true, '2026-11-02 06:00+00');
select is((select v2 from migration.compare_totals((select ids from scope3)) where check_name = 'check-ins unexplained'), 1::bigint,
  'check-ins: one old tick with no v2 row and no reason is unexplained');
select throws_like($$ select migration.assert_compare((select ids from scope3)) $$, '%check-ins unexplained%',
  'the gate fails on an unexplained check-in');
-- Reported with a reason, it is explained.
insert into migration.issues (kind, old_table, old_id) values ('checkin_not_moved', 'checkins', 'e9200000-0000-4000-8000-000000000001');
select lives_ok($$ select migration.assert_compare((select ids from scope3)) $$,
  'a check-in reported with a reason is explained');
rollback to savepoint s;

select * from finish();
rollback;
