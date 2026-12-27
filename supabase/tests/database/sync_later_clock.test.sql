-- SYNC-LATER part B (#830, 27 Dec, c584 points 5 and 7): the phone sends its own clock with each tick, and the tick's time is
-- moved by the difference from ours when that's more than 5 minutes, so a wrong clock neither loses an honest tick nor lets in a
-- late one, and a slow line costs nothing. Every call keeps the 14 days. set_task_done gives back the day's status; admins see
-- which ticks arrived late. Own rows (5c5-*); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(18);

create function pg_temp.id(x text) returns uuid language sql as $$ select ('5c500000-0000-4000-8000-0000000000' || x)::uuid $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(p_user), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
-- A tick as the phone sends it: the time its own clock says it was made, and (new apps) what its clock says now.
create function pg_temp.tick(p_task text, p_day text, p_made text, p_phone_now text) returns jsonb language sql as $$
  select public.set_task_done(pg_temp.id(p_task), p_day::date, true, gen_random_uuid(), p_made::timestamptz, p_phone_now::timestamptz) $$;
create function pg_temp.made(p_task text, p_day text) returns timestamptz language sql as $$
  select ticked_at from public.task_days where task_id = pg_temp.id(p_task) and day = p_day::date $$;

insert into auth.users (id, email) values (pg_temp.id('e1'), '5c5-1@example.test'), (pg_temp.id('e2'), '5c5-admin@example.test');
update public.profiles set time_zone = 'Africa/Lagos', first_name = 'Sample' where id = pg_temp.id('e1');
insert into public.spaces (id, slug, name) values (pg_temp.id('a1'), '5c5-clock', 'Sample Circle');
insert into public.space_settings (space_id) values (pg_temp.id('a1'));
insert into public.memberships (space_id, user_id, role, created_at) values
  (pg_temp.id('a1'), pg_temp.id('e1'), 'member', '2027-03-01 06:00+00'),
  (pg_temp.id('a1'), pg_temp.id('e2'), 'admin', '2027-03-01 06:00+00');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  (pg_temp.id('b1'), pg_temp.id('a1'), pg_temp.id('e1'), '2027-03-01', 'health', 'Walk', 30, 'walks');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from)
select pg_temp.id('c' || n), pg_temp.id('a1'), pg_temp.id('e1'), pg_temp.id('b1'), 'Action ' || n, '2027-03-10' from generate_series(1, 4) n;

-- The 10th locks at 22:00 UTC. A phone whose clock is 3 hours slow ticks at 22:30 real time (after the lock): it says 19:30. --
select pg_temp.at('2027-03-10 22:40+00');
select pg_temp.act_as('e1');
select throws_ok($$ select pg_temp.tick('c1', '2027-03-10', '2027-03-10 19:30+00', '2027-03-10 19:40+00') $$, 'P0001', 'day_locked',
  'a slow clock can''t let in a tick made after the lock: its time is moved by the difference');

-- A phone whose clock is 3 hours fast ticks at 21:00 real time (before the lock): it says 00:00 on the 11th. ----------------------
select lives_ok($$ select pg_temp.tick('c2', '2027-03-10', '2027-03-11 00:00+00', '2027-03-11 01:40+00') $$,
  'a fast clock doesn''t lose an honest tick');
select is(pg_temp.made('c2', '2027-03-10'), '2027-03-10 21:00+00'::timestamptz, 'it''s kept at the real time it was made');

-- A slow line: a right clock, a tick at 22:59:50 Lagos (21:59:50 UTC), 15 seconds on the way. Under 5 minutes, nothing is moved.
select pg_temp.at('2027-03-10 22:00:05+00');
select lives_ok($$ select pg_temp.tick('c3', '2027-03-10', '2027-03-10 21:59:50+00', '2027-03-10 21:59:50+00') $$,
  'a tick made ten seconds before the lock that takes 15 seconds to arrive counts');
select is(pg_temp.made('c3', '2027-03-10'), '2027-03-10 21:59:50+00'::timestamptz, 'at the time the phone gave');
-- A clock 10 minutes slow: a tick really made at 23:06 Lagos says 22:56, and is sent a minute later.
select pg_temp.at('2027-03-10 22:07+00');
select throws_ok($$ select pg_temp.tick('c4', '2027-03-10', '2027-03-10 21:56+00', '2027-03-10 21:57+00') $$, 'P0001', 'day_locked',
  'a clock 10 minutes slow can''t let in a tick made after the lock');
-- An app that sends no clock (the version saved on a phone that was offline): the 14 days hold for it too.
select pg_temp.at('2027-03-12 09:00+00');
select lives_ok($$ select public.set_task_done(pg_temp.id('c4'), '2027-03-11', true, gen_random_uuid(), '2027-03-11 21:00+00') $$,
  'without a clock, a tick a day and a half late still counts');

-- A new app's tick 3 days late, with a right clock: counts, and the day's status comes back. ------------------------------------
select pg_temp.at('2027-03-13 09:00+00');
select is(pg_temp.tick('c4', '2027-03-10', '2027-03-10 21:00+00', '2027-03-13 09:00+00') ->> 'status', 'missed',
  'three days late with a right clock it counts; at 3 of 4 the phone is told the day is still missed');
select is(pg_temp.tick('c1', '2027-03-10', '2027-03-10 21:30+00', '2027-03-13 09:00+00') ->> 'status', 'perfect',
  'the fourth, made before the lock this time: the phone is told the day is perfect');
reset role;

-- Admins see the late ticks: day, how many, made at, arrived at ---------------------------------------------------------------
select pg_temp.act_as('e2');
create temp table late as select x from jsonb_array_elements(public.missed_days_for_admin(pg_temp.id('a1')) -> 'late') x;
reset role;
select is((select count(*)::int from late), 2, 'two lines: the member''s 10th and 11th');
create temp table late0 as select * from late;
delete from late where x ->> 'day' <> '2027-03-10';
select is((select x ->> 'ticks' from late), '4', 'with the four ticks that came after the lock (22:00:05, 22:40, and two on the 13th)');
select is((select (x ->> 'made_from')::timestamptz from late), '2027-03-10 21:00+00'::timestamptz, 'made from 21:00');
select is((select (x ->> 'arrived')::timestamptz from late), '2027-03-13 09:00+00'::timestamptz, 'the last arrived on the 13th');
select is((select x ->> 'status' from late), 'counts', 'and only whether the day counts, not its score');
select is((select x ->> 'status' from late0 where x ->> 'day' = '2027-03-11'), null,
  'the 11th, put right when the 10th counted (pardoned), shows neither: nothing else leaves the database');
select pg_temp.act_as('e1');
select throws_ok($$ select public.missed_days_for_admin(pg_temp.id('a1')) $$, '42501', null, 'a member can''t read it');
-- An untick that reaches us late isn't a late tick: the 11th's one tick is taken back (the day was missed anyway), and its line goes.
select lives_ok($$ select public.set_task_done(pg_temp.id('c4'), '2027-03-11', false, gen_random_uuid(), '2027-03-11 21:30+00', '2027-03-13 09:00+00') $$,
  'a late untick on the missed 11th is taken');
select pg_temp.act_as('e2');
select is((select count(*)::int from jsonb_array_elements(public.missed_days_for_admin(pg_temp.id('a1')) -> 'late') x where x ->> 'day' = '2027-03-11'), 0,
  'and the 11th has no late-tick line now: only ticks count, not unticks');
reset role;

select * from finish();
rollback;
