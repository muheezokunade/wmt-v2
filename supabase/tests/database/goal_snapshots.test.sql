-- GOAL-SIM 3: where a goal was heading at the start of the month. The first one kept stays, only its member reads it, it's in
-- Download my data, it goes with the goal and the account, and it's kept for 13 months. Synthetic people only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(32);

select set_config('wmt.test_now', '2027-01-04 11:00+00', true);
insert into auth.users (id, email)
select ('a3000000-0000-4000-8000-0000000000' || x)::uuid, 'gs-' || x || '@example.test' from unnest(array['e1', 'e2', 'e3']) x;
insert into public.spaces (id, slug, name) values
  ('a3000000-0000-4000-8000-0000000000a1', 'gs-one', 'One'), ('a3000000-0000-4000-8000-0000000000a2', 'gs-two', 'Two');
insert into public.space_settings (space_id) values ('a3000000-0000-4000-8000-0000000000a1'), ('a3000000-0000-4000-8000-0000000000a2');
insert into public.memberships (space_id, user_id) values
  ('a3000000-0000-4000-8000-0000000000a1', 'a3000000-0000-4000-8000-0000000000e1'),
  ('a3000000-0000-4000-8000-0000000000a1', 'a3000000-0000-4000-8000-0000000000e2');
insert into public.memberships (space_id, user_id, role) values
  ('a3000000-0000-4000-8000-0000000000a1', 'a3000000-0000-4000-8000-0000000000e3', 'owner');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit, position, dropped_from) values
  ('a3000000-0000-4000-8000-0000000000b1', 'a3000000-0000-4000-8000-0000000000a1', 'a3000000-0000-4000-8000-0000000000e1', '2027-01-01', 'learning', 'Read more', 150, 'pages', 0, null),
  ('a3000000-0000-4000-8000-0000000000b2', 'a3000000-0000-4000-8000-0000000000a1', 'a3000000-0000-4000-8000-0000000000e1', '2026-12-01', 'learning', 'Last month', 150, 'pages', 0, null),
  ('a3000000-0000-4000-8000-0000000000b3', 'a3000000-0000-4000-8000-0000000000a1', 'a3000000-0000-4000-8000-0000000000e1', '2027-01-01', 'work', 'Dropped', 150, 'pages', 1, '2027-01-03'),
  ('a3000000-0000-4000-8000-0000000000b4', 'a3000000-0000-4000-8000-0000000000a1', 'a3000000-0000-4000-8000-0000000000e2', '2027-01-01', 'work', 'Somebody else''s', 150, 'pages', 0, null),
  ('a3000000-0000-4000-8000-0000000000b5', 'a3000000-0000-4000-8000-0000000000a1', 'a3000000-0000-4000-8000-0000000000e1', '2027-01-01', 'health', 'Walk', 20, 'walks', 2, null);

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'a3000000-0000-4000-8000-0000000000' || p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.as_owner() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;
create function pg_temp.one(p_goal text, p_more jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('goal', 'a3000000-0000-4000-8000-0000000000' || p_goal, 'until', '2027-12-31', 'recorded', 10, 'from', '2027-01-01',
    'projected', 1444, 'activity', 'general', 'basis', 'plan', 'rate', 0.8, 'per_week', 35, 'each', 5,
    'series', jsonb_build_array('a3000000-0000-4000-8000-0000000000c1'), 'engine', 1) || p_more
$$;
create function pg_temp.keep(variadic p_rows jsonb[]) returns integer language sql as $$
  select public.keep_goal_snapshots('a3000000-0000-4000-8000-0000000000a1', to_jsonb(p_rows))
$$;

-- What's kept --------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('e1');
select is(pg_temp.keep(pg_temp.one('b1'), pg_temp.one('b2'), pg_temp.one('b3'), pg_temp.one('b4')), 1,
  'only their own goal of this month is kept: not last month''s, a dropped one, or somebody else''s');
select results_eq($$ select goal_id::text, month, taken_on, until, recorded, projected, unit, per_week, each_time, rate, basis, series::text[] from public.goal_snapshots $$,
  $$ values ('a3000000-0000-4000-8000-0000000000b1', '2027-01-01'::date, '2027-01-04'::date, '2027-12-31'::date, 10.00, 1444.00, 'pages', 35.00, 5.00, 0.80, 'plan', array['a3000000-0000-4000-8000-0000000000c1']) $$,
  'with the day it was taken, and the goal''s own unit');
select is(pg_temp.keep(pg_temp.one('b1', '{"projected": 9000, "rate": 1}')), 0, 'a second one changes nothing');
select is((select projected from public.goal_snapshots), 1444.00, 'the first one stays');
select is(pg_temp.keep(pg_temp.one('b1'), pg_temp.one('b5', '{"each": null}')), 1, 'a goal that had none yet still gets one');
select is((select count(*)::int from public.goal_snapshots where each_time is null), 1, 'with no single amount when its actions differ');
select is(public.keep_goal_snapshots('a3000000-0000-4000-8000-0000000000a1', '[]'), 0, 'nothing to keep is fine');

-- What's refused -----------------------------------------------------------------------------------------------------------
select throws_ok($$ select pg_temp.keep(pg_temp.one('b1', '{"projected": -1}')) $$, '23514', null, 'an amount under 0');
select throws_ok($$ select pg_temp.keep(pg_temp.one('b1', '{"rate": 1.1}')) $$, '23514', null, 'more than all of it');
select throws_ok($$ select pg_temp.keep(pg_temp.one('b1', '{"basis": "guess"}')) $$, '23514', null, 'a basis we don''t know');
select throws_ok($$ select pg_temp.keep(pg_temp.one('b1', '{"until": "2027-01-04"}')) $$, '23514', null, 'a last day that isn''t ahead');
select throws_ok($$ select pg_temp.keep(pg_temp.one('b1', '{"until": "2030-01-01"}')) $$, '23514', null, 'a last day more than two years ahead');
select throws_ok($$ select public.keep_goal_snapshots('a3000000-0000-4000-8000-0000000000a1', '{}') $$, '22023', 'bad_rows', 'something that isn''t a list');
select throws_ok($$ select public.keep_goal_snapshots('a3000000-0000-4000-8000-0000000000a1', (select jsonb_agg(1) from generate_series(1, 51))) $$, '22023', 'bad_rows', 'more than 50 at once');
select throws_ok($$ select public.keep_goal_snapshots('a3000000-0000-4000-8000-0000000000a2', '[]') $$, '42501', 'not_allowed', 'a Space they aren''t in');
select throws_ok($$ insert into public.goal_snapshots (goal_id) values (gen_random_uuid()) $$, '42501', null, 'writing to the table');
select throws_ok($$ update public.goal_snapshots set projected = 1 $$, '42501', null, 'changing one');
select throws_ok($$ delete from public.goal_snapshots $$, '42501', null, 'deleting one');

-- Who reads it -------------------------------------------------------------------------------------------------------------
select is(jsonb_array_length(public.export_my_data() -> 'goal_snapshots'), 2, 'theirs are in Download my data');
select pg_temp.act_as('e2');
select is((select count(*)::int from public.goal_snapshots), 0, 'another member of the Space sees none');
select is(jsonb_array_length(public.export_my_data() -> 'goal_snapshots'), 0, 'nor in their download');
select pg_temp.act_as('e3');
select is((select count(*)::int from public.goal_snapshots), 0, 'nor does the Space''s owner');
select pg_temp.as_owner();
set local role anon;
select throws_ok($$ select public.keep_goal_snapshots('a3000000-0000-4000-8000-0000000000a1', '[]') $$, '42501', null, 'nobody signed out can write');
reset role;
select is_empty($$ select column_name::text from information_schema.columns where table_schema = 'public' and table_name = 'goal_snapshots'
                    and column_name ~ 'due|days|excused|pause|title' $$, 'no title, and no count of days');

-- Away and back: a removed member writes nothing, and what they had is still theirs.
update public.memberships set status = 'removed' where user_id = 'a3000000-0000-4000-8000-0000000000e1';
select pg_temp.act_as('e1');
select throws_ok($$ select pg_temp.keep(pg_temp.one('b1')) $$, '42501', 'not_allowed', 'a removed member can''t keep one');
select pg_temp.as_owner();
update public.memberships set status = 'active' where user_id = 'a3000000-0000-4000-8000-0000000000e1';
select pg_temp.act_as('e1');
select is((select count(*)::int from public.goal_snapshots), 2, 'back again, theirs are still there');
select is(pg_temp.keep(pg_temp.one('b1', '{"projected": 1}')), 0, 'and the first one still stays');
select pg_temp.as_owner();

-- When it goes -------------------------------------------------------------------------------------------------------------
delete from public.goals where id = 'a3000000-0000-4000-8000-0000000000b5';
select is((select count(*)::int from public.goal_snapshots where user_id = 'a3000000-0000-4000-8000-0000000000e1'), 1, 'it goes with its goal');
insert into public.goal_snapshots (goal_id, space_id, user_id, month, taken_on, until, recorded, recorded_from, projected, activity, unit, basis, rate, per_week, engine)
select g.id, g.space_id, g.owner_id, m.month, m.month, m.month + 30, 0, m.month, 1, 'general', 'pages', 'plan', 0.8, 1, 1
  from (values ('b2', (date_trunc('month', now()) - interval '13 months')::date), ('b4', (date_trunc('month', now()) - interval '14 months')::date)) m(goal, month)
  join public.goals g on g.id = ('a3000000-0000-4000-8000-0000000000' || m.goal)::uuid;
do $$ begin execute (select command from cron.job where jobname = 'wmt-goal-snapshots'); end $$;
select results_eq($$ select right(goal_id::text, 2) from public.goal_snapshots where user_id::text like 'a3000000-%' order by 1 $$, $$ values ('b1'), ('b2') $$,
  'the nightly job deletes one of 14 months ago and leaves one of 13');
select ok((select ok and processed_rows >= 1 from private.job_runs where job = 'wmt-goal-snapshots' order by id desc limit 1), 'and leaves its receipt');
select is((select count(*)::int from private.job_expectations where job = 'wmt-goal-snapshots'), 1, 'a night without it is noticed');
delete from auth.users where id = 'a3000000-0000-4000-8000-0000000000e1';
select is((select count(*)::int from public.goal_snapshots where user_id = 'a3000000-0000-4000-8000-0000000000e1'), 0, 'they go with the account');

select * from finish();
rollback;
