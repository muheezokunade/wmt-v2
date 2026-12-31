-- MG-01 part 2, slice 1: migration.run moves members, families, pairs, goals and actions (Option A)
-- and check-ins from the old app's export, reports what it can't move, and runs twice with the
-- same result; one member can be moved alone. Synthetic old rows only; all rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(14);
-- The restore test runs this on a copy of a live group too: only this test's old records count. Rolls back.
do $$ declare t regclass; begin
  for t in select oid from pg_class where relnamespace = 'migration'::regnamespace and relkind = 'r' loop
    execute format('truncate %s cascade', t);
  end loop;
end $$;

select set_config('wmt.test_now', '2026-12-04 09:00+00', true);
-- v2 accounts (made through Supabase Auth's admin API in a real run).
insert into auth.users (id, email) values
  ('a9000000-0000-4000-8000-0000000000e1', 'mg-amina@example.test'),
  ('a9000000-0000-4000-8000-0000000000e2', 'mg-halimah@example.test'),
  ('a9000000-0000-4000-8000-0000000000e3', 'mg-yusuf@example.test');

-- The old app's export.
insert into migration.old_users (id, email, is_active, is_admin, created_at) values
  ('b9000000-0000-4000-8000-000000000001', 'MG-Amina@Example.test', true, false, '2026-03-01'),
  ('b9000000-0000-4000-8000-000000000002', 'mg-halimah@example.test', true, false, '2026-03-01'),
  ('b9000000-0000-4000-8000-000000000003', 'mg-yusuf@example.test', true, false, '2026-03-01'),
  ('b9000000-0000-4000-8000-000000000004', 'mg-nobody@example.test', true, false, '2026-03-01');
insert into migration.old_user_profiles (user_id, display_name, gender, timezone) values
  ('b9000000-0000-4000-8000-000000000001', 'Amina Bello', 'female', 'Europe/London'),
  ('b9000000-0000-4000-8000-000000000003', 'Yusuf', 'male', 'Not/AZone');
insert into migration.old_onboarding_profiles (user_id, preferred_name, gender) values
  ('b9000000-0000-4000-8000-000000000002', 'Halimah', 'female');
insert into migration.old_families (id, name) values ('b9000000-0000-4000-8000-0000000000f1', 'MG Sabr');
insert into migration.old_family_members (user_id, family_id, assigned_at)
select u, 'b9000000-0000-4000-8000-0000000000f1', '2026-03-02'
  from unnest(array['b9000000-0000-4000-8000-000000000001', 'b9000000-0000-4000-8000-000000000002', 'b9000000-0000-4000-8000-000000000003']::uuid[]) u;
insert into migration.old_buddy_relationships (id, user_one_id, user_two_id, status, started_at) values
  ('b9000000-0000-4000-8000-0000000000b1', 'b9000000-0000-4000-8000-000000000001', 'b9000000-0000-4000-8000-000000000002', 'active', '2026-03-02'),
  ('b9000000-0000-4000-8000-0000000000b2', 'b9000000-0000-4000-8000-000000000003', 'b9000000-0000-4000-8000-000000000002', 'active', '2026-03-02');
insert into migration.old_goals (id, user_id, pillar, text, schedule, start_date, end_date, non_negotiable) values
  ('b9000000-0000-4000-8000-0000000000c1', 'b9000000-0000-4000-8000-000000000001', 'Faith', 'Read 2 pages of Qur''an', '{}', '2026-10-15', null, false),
  ('b9000000-0000-4000-8000-0000000000c2', 'b9000000-0000-4000-8000-000000000001', 'Health', 'Walk 20 minutes', '{1,3,5}', '2026-11-01', '2026-11-30', false),
  ('b9000000-0000-4000-8000-0000000000c3', 'b9000000-0000-4000-8000-000000000001', 'Faith', 'Pray Fajr on time', '{}', '2026-11-01', null, true);
insert into migration.old_checkins (id, goal_id, user_id, date, completed, updated_at) values
  ('b9000000-0000-4000-8000-0000000000d1', 'b9000000-0000-4000-8000-0000000000c1', 'b9000000-0000-4000-8000-000000000001', '2026-10-20', true, '2026-10-20 06:00+00'),
  ('b9000000-0000-4000-8000-0000000000d2', 'b9000000-0000-4000-8000-0000000000c2', 'b9000000-0000-4000-8000-000000000001', '2026-11-04', true, '2026-11-04 17:00+00'),
  ('b9000000-0000-4000-8000-0000000000d3', 'b9000000-0000-4000-8000-0000000000c3', 'b9000000-0000-4000-8000-000000000001', '2026-11-10', false, '2026-11-10 06:00+00'),
  ('b9000000-0000-4000-8000-0000000000d4', 'b9000000-0000-4000-8000-0000000000c1', 'b9000000-0000-4000-8000-000000000001', '2026-12-05', true, null),
  ('b9000000-0000-4000-8000-0000000000d5', 'b9000000-0000-4000-8000-0000000000c3', 'b9000000-0000-4000-8000-000000000001', '2026-12-01', true, null);

create function pg_temp.mine(p_table text) returns int language plpgsql as $$
declare n int;
begin
  execute format('select count(*)::int from public.%I where %s in (%L::uuid, %L::uuid, %L::uuid)', p_table,
    case when p_table in ('goals', 'tasks', 'task_days') then 'owner_id' when p_table = 'buddy_pairs' then 'member_a' else 'user_id' end,
    'a9000000-0000-4000-8000-0000000000e1', 'a9000000-0000-4000-8000-0000000000e2', 'a9000000-0000-4000-8000-0000000000e3') into n;
  return n;
end $$;

-- One member alone first.
select is(migration.run('mg-halimah@example.test') ->> 'members', '1', 'one member can be moved alone');
select is((select count(*)::int from public.memberships where user_id = 'a9000000-0000-4000-8000-0000000000e1'), 0, 'and nobody else is touched');

-- Then everyone.
select results_eq($$ select (j ->> 'actions')::int, (j ->> 'checkins')::int from (select migration.run() j) x $$,
  $$ values (5, 3) $$,
  'five actions (Qur''an in Oct, Nov and Dec; Walk in Nov; Fajr in Nov) and three past check-ins');

select results_eq($$ select first_name, gender, time_zone from public.profiles where id in
                      ('a9000000-0000-4000-8000-0000000000e1', 'a9000000-0000-4000-8000-0000000000e2', 'a9000000-0000-4000-8000-0000000000e3') order by first_name $$,
  $$ values ('Amina', 'sister', 'Europe/London'), ('Halimah', 'sister', 'Africa/Lagos'), ('Yusuf', 'brother', 'Africa/Lagos') $$,
  'profiles: first names, Brother/Sister, a valid old time zone (an invalid one stays Lagos)');
select is((select count(*)::int from public.buddy_family_members fm join public.buddy_families f on f.id = fm.family_id
            where f.name = 'MG Sabr' and fm.left_on is null), 3, 'the family and its three members');
select is(pg_temp.mine('buddy_pairs'), 1, 'the same-gender buddy pair moves');
select results_eq($$ select kind, old_id from migration.issues where old_id in ('b9000000-0000-4000-8000-000000000004', 'b9000000-0000-4000-8000-0000000000b2',
                                                                                 'b9000000-0000-4000-8000-0000000000c3') order by kind $$,
  $$ values ('no_v2_account', 'b9000000-0000-4000-8000-000000000004'), ('pair_breaks_rules', 'b9000000-0000-4000-8000-0000000000b2'),
            ('prayer_to_builtin', 'b9000000-0000-4000-8000-0000000000c3') $$,
  'reported for an admin: no v2 account, a brother–sister buddy pair, a prayer action now built in');

select results_eq($$ select to_char(month, 'YYYY-MM'), title, target_value from public.goals
                      where owner_id = 'a9000000-0000-4000-8000-0000000000e1' order by month, title $$,
  $$ values ('2026-10', 'Faith', 17), ('2026-11', 'Faith', 60),
            ('2026-11', 'Health', 13), ('2026-12', 'Faith', 31) $$,
  'Option A: one goal per pillar per month, its target the scheduled days of its actions');
select results_eq($$ select t.title, t.effective_from, t.effective_to, t.schedule::text, t.days from public.tasks t
                      join public.goals g on g.id = t.goal_id
                     where t.owner_id = 'a9000000-0000-4000-8000-0000000000e1' and g.month = '2026-11-01' order by t.title $$,
  $$ values ('Pray Fajr on time', '2026-11-01'::date, '2026-11-30'::date, 'daily', null::smallint[]),
            ('Read 2 pages of Qur''an', '2026-11-01'::date, '2026-11-30'::date, 'daily', null::smallint[]),
            ('Walk 20 minutes', '2026-11-01'::date, '2026-11-30'::date, 'days', '{1,3,5}'::smallint[]) $$,
  'each action in its month, with its schedule (0 = Sunday, as in the old app)');
select is((select must from public.tasks where owner_id = 'a9000000-0000-4000-8000-0000000000e1' and builtin = 'fajr' and effective_to is null),
  true, 'from this month the built-in Fajr is MUST, as her old non-negotiable Fajr was');
select results_eq($$ select day, done from public.task_days where owner_id = 'a9000000-0000-4000-8000-0000000000e1' order by day $$,
  $$ values ('2026-10-20'::date, true), ('2026-11-04'::date, true), ('2026-11-10'::date, false) $$,
  'past check-ins move, unticks too; a future one and one for a now-built-in prayer don''t');

-- Twice: the same result.
create temp table before as
select pg_temp.mine('goals') g, pg_temp.mine('tasks') t, pg_temp.mine('task_days') d, pg_temp.mine('buddy_pairs') p,
       pg_temp.mine('buddy_family_members') f, pg_temp.mine('memberships') m, (select count(*) from migration.issues)::int i;
select results_eq($$ select (j ->> 'actions')::int, (j ->> 'checkins')::int, (j ->> 'pairs')::int, (j ->> 'family_members')::int
                      from (select migration.run() j) x $$,
  $$ values (0, 0, 0, 0) $$, 'a second run moves nothing new');
select results_eq(
  $$ select pg_temp.mine('goals'), pg_temp.mine('tasks'), pg_temp.mine('task_days'), pg_temp.mine('buddy_pairs'),
            pg_temp.mine('buddy_family_members'), pg_temp.mine('memberships'), (select count(*) from migration.issues)::int $$,
  $$ select g, t, d, p, f, m, i from before $$, 'and every count is the same');

select ok(not has_schema_privilege('authenticated', 'migration', 'usage'), 'members can''t reach the migration schema');

select * from finish();
rollback;
