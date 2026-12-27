-- SYNC-LATER part A, the other kinds of day (#830, 27 Dec): a late tick on a paused, free or excused day changes nothing and
-- tells nobody; an action ended since still takes its late tick for a day it was on; the last day of a finished month comes
-- right; two phones end with the newest tap; a day an admin undid stays undone, owes nothing again and tells nobody; a day
-- before the member's first counted day changes nothing. Own rows (5c2-*); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(31);

create function pg_temp.id(x text) returns uuid language sql as $$ select ('5c200000-0000-4000-8000-0000000000' || x)::uuid $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(p_user), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.tick(p_task text, p_day text, p_made text, p_done boolean default true) returns jsonb language sql as $$
  select public.set_task_done(pg_temp.id(p_task), p_day::date, p_done, gen_random_uuid(), p_made::timestamptz, private.rules_now()) $$;  -- part B: the phone's clock is right
create function pg_temp.try(p_task text, p_day text, p_made text) returns text language plpgsql as $$
begin perform pg_temp.tick(p_task, p_day, p_made); return 'taken'; exception when others then return sqlerrm; end $$;
create function pg_temp.close(p_user text, p_day text) returns text language sql as $$
  select private.close_member_day(pg_temp.id('a1'), pg_temp.id(p_user), p_day::date)::text $$;
create function pg_temp.status(p_user text, p_day text) returns text language sql as $$
  select status::text from public.day_results where user_id = pg_temp.id(p_user) and day = p_day::date $$;
create function pg_temp.told(p_user text) returns int language sql as $$
  select count(*)::int from public.notifications where user_id = pg_temp.id(p_user) and title = 'A missed day was undone' $$;

insert into auth.users (id, email) values (pg_temp.id('e1'), '5c2-1@example.test'), (pg_temp.id('e2'), '5c2-2@example.test'),
  (pg_temp.id('e3'), '5c2-3@example.test'), (pg_temp.id('e4'), '5c2-4@example.test');
update public.profiles set time_zone = 'Africa/Lagos' where id in (pg_temp.id('e1'), pg_temp.id('e2'), pg_temp.id('e3'), pg_temp.id('e4'));
update public.profiles set gender = 'sister' where id = pg_temp.id('e3');
insert into public.spaces (id, slug, name) values (pg_temp.id('a1'), '5c2-days', 'Sample Circle');
insert into public.space_settings (space_id) values (pg_temp.id('a1'));
insert into public.memberships (space_id, user_id, role, created_at) values
  (pg_temp.id('a1'), pg_temp.id('e1'), 'member', '2027-03-01 06:00+00'),
  (pg_temp.id('a1'), pg_temp.id('e2'), 'member', '2027-03-01 06:00+00'),
  (pg_temp.id('a1'), pg_temp.id('e3'), 'member', '2027-03-01 06:00+00'),
  (pg_temp.id('a1'), pg_temp.id('e4'), 'member', '2027-03-01 06:00+00');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  (pg_temp.id('b1'), pg_temp.id('a1'), pg_temp.id('e1'), '2027-03-01', 'health', 'Walk', 30, 'walks'),
  (pg_temp.id('b2'), pg_temp.id('a1'), pg_temp.id('e2'), '2027-03-01', 'health', 'Walk', 30, 'walks'),
  (pg_temp.id('b3'), pg_temp.id('a1'), pg_temp.id('e3'), '2027-03-01', 'health', 'Walk', 30, 'walks'),
  (pg_temp.id('b4'), pg_temp.id('a1'), pg_temp.id('e4'), '2027-03-01', 'health', 'Walk', 30, 'walks');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from, effective_to) values
  (pg_temp.id('c1'), pg_temp.id('a1'), pg_temp.id('e1'), pg_temp.id('b1'), 'Walk', '2027-03-10', null),
  (pg_temp.id('c2'), pg_temp.id('a1'), pg_temp.id('e2'), pg_temp.id('b2'), 'Walk', '2027-03-10', null),
  (pg_temp.id('c6'), pg_temp.id('a1'), pg_temp.id('e2'), pg_temp.id('b2'), 'Stretch', '2027-03-20', '2027-03-21'),
  (pg_temp.id('c3'), pg_temp.id('a1'), pg_temp.id('e3'), pg_temp.id('b3'), 'Walk', '2027-03-10', null),
  (pg_temp.id('c4'), pg_temp.id('a1'), pg_temp.id('e4'), pg_temp.id('b4'), 'Walk', '2027-03-10', null);
-- u3 (a sister) sets her Walk aside on excused days, and is excused on the 11th.
update public.tasks set excused = true where id = pg_temp.id('c3');
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.id('e3'), '2027-03-11', '2027-03-12');  -- back on the 12th
-- u4's first counted day is the 15th: before it, her days are practice.
insert into private.rules_first (space_id, user_id, since, counts_from) values (pg_temp.id('a1'), pg_temp.id('e4'), '2027-03-01', '2027-03-15');
-- u1 is paused on the 12th; the 13th is a free day for everyone.
insert into public.pauses (space_id, user_id, start_day, end_day) values (pg_temp.id('a1'), pg_temp.id('e1'), '2027-03-12', '2027-03-12');
insert into public.free_days (space_id, day, reason) values (pg_temp.id('a1'), '2027-03-13', 'Sample free day');

select pg_temp.at('2027-03-13 22:05+00');
select is(pg_temp.close('e1', '2027-03-12'), 'paused', '(setup) u1''s 12th is paused');
select is(pg_temp.close('e1', '2027-03-13'), 'free', '(setup) the 13th is free');

select pg_temp.at('2027-03-14 09:00+00');
select pg_temp.act_as('e1');
select lives_ok($$ select pg_temp.tick('c1', '2027-03-12', '2027-03-12 20:00+00') $$, 'a late tick on a paused day is taken');
select lives_ok($$ select pg_temp.tick('c1', '2027-03-13', '2027-03-13 20:00+00') $$, 'and on a free day');
reset role;
select is(pg_temp.status('e1', '2027-03-12'), 'paused', 'the paused day stays paused');
select is(pg_temp.status('e1', '2027-03-13'), 'free', 'the free day stays free');
select is(pg_temp.told('e1'), 0, 'and nobody is told anything');

-- u2's action ends on the 31st (she changed it for April). The 31st was missed; her phone sends it on 2 April. ---------------
update public.tasks set effective_to = '2027-04-01' where id = pg_temp.id('c2');
select pg_temp.at('2027-03-31 22:05+00');
select is(pg_temp.close('e2', '2027-03-31'), 'missed', '(setup) u2''s 31 March, the month''s last day, is missed');
select pg_temp.at('2027-04-02 09:00+00');
select pg_temp.act_as('e2');
select lives_ok($$ select pg_temp.tick('c2', '2027-03-31', '2027-03-31 20:00+00') $$,
  'an action ended since still takes a late tick for a day it was on, in a month that has finished');
reset role;
select is(pg_temp.status('e2', '2027-03-31'), 'perfect', 'the last day of March counts');

-- Two phones: one ticked at 9pm, the other unticked at 9:30pm; they reach us in the wrong order. The newest tap wins. --------
select pg_temp.act_as('e2');
select pg_temp.tick('c2', '2027-03-30', '2027-03-30 20:30+00', false);
select pg_temp.tick('c2', '2027-03-30', '2027-03-30 20:00+00', true);
reset role;
select is((select done from public.task_days where task_id = pg_temp.id('c2') and day = '2027-03-30'), false,
  'two phones: the older tap arriving last doesn''t undo the newer one');
select is(pg_temp.status('e2', '2027-03-30'), 'missed', 'so the 30th is missed, as the newest tap says');

-- An excused day: u3's only action is set aside, so the day asks nothing; a late tick changes nothing ----------------------
select pg_temp.at('2027-03-11 22:05+00');
select is(pg_temp.close('e3', '2027-03-11'), 'no_tasks', '(setup) u3''s excused 11th asks nothing');
select pg_temp.at('2027-03-12 09:00+00');
select pg_temp.act_as('e3');
select ok(pg_temp.try('c3', '2027-03-11', '2027-03-11 20:00+00') in ('taken', 'task_not_on_day'),
  'a late tick for an action set aside that day is taken or has nowhere to go; either way it changes nothing');
reset role;
select is(pg_temp.status('e3', '2027-03-11'), 'no_tasks', 'the excused day stays as it was');
select is(pg_temp.told('e3'), 0, 'and nobody is told');

-- Before the first counted day: practice, so a late tick changes nothing ---------------------------------------------------
select pg_temp.at('2027-03-14 22:05+00');
select is(pg_temp.close('e4', '2027-03-14'), 'no_tasks', '(setup) u4''s 14th, before her first counted day, is practice');
select pg_temp.at('2027-03-15 09:00+00');
select pg_temp.act_as('e4');
select ok(pg_temp.try('c4', '2027-03-14', '2027-03-14 20:00+00') in ('taken', 'task_not_on_day'), 'a late practice tick has nowhere to count');
reset role;
select is(pg_temp.status('e4', '2027-03-14'), 'no_tasks', 'the practice day stays practice');
select is((select count(*)::int from public.miss_items where member_id = pg_temp.id('e4')), 0, 'nothing is owed');
select is(pg_temp.told('e4'), 0, 'and nobody is told');

-- An admin already undid u2's 20th. Late ticks reach us: one (not enough), then the second -----------------------------------
select pg_temp.at('2027-03-20 22:05+00');
select is(pg_temp.close('e2', '2027-03-20'), 'missed', '(setup) u2''s 20th is missed');
insert into public.missed_day_undos (space_id, user_id, day, undone_at, batch, followed)
values (pg_temp.id('a1'), pg_temp.id('e2'), '2027-03-20', '2027-03-21 07:00+00', gen_random_uuid(), false);
select pg_temp.at('2027-03-21 07:00+00');
select is(pg_temp.close('e2', '2027-03-20'), 'pardoned', '(setup) an admin undoes it: pardoned, nothing owed');
select pg_temp.at('2027-03-22 09:00+00');
select pg_temp.act_as('e2');
select lives_ok($$ select pg_temp.tick('c2', '2027-03-20', '2027-03-20 20:00+00') $$, 'the first late tick (1 of 2) is taken');
reset role;
select is(pg_temp.status('e2', '2027-03-20'), 'pardoned', 'not enough to count: the day stays undone');
select is((select count(*)::int from public.miss_items where member_id = pg_temp.id('e2') and day = '2027-03-20' and status <> 'void'), 0,
  'nothing is owed again');
select is(pg_temp.told('e2'), 1, 'nobody is told anything (her one notice is for 31 March)');
-- The second tick makes the day perfect by its ticks: it reads perfect (with its coins) rather than undone. Still nothing owed,
-- and nobody told. (Question for the Reviewer on #830: keep it as pardoned instead?)
select pg_temp.act_as('e2');
select lives_ok($$ select pg_temp.tick('c6', '2027-03-20', '2027-03-20 20:00+00') $$, 'the second late tick is taken');
reset role;
select is(pg_temp.status('e2', '2027-03-20'), 'perfect', 'with every action ticked, the day reads perfect');
select is((select count(*)::int from public.miss_items where member_id = pg_temp.id('e2') and day = '2027-03-20' and status <> 'void'), 0,
  'still nothing owed');
select is(pg_temp.told('e2'), 1, 'and still nobody told');

select * from finish();
rollback;
