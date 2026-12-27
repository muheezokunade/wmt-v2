-- SYNC-LATER part A, the other kinds of day (#830, 27 Dec): a late tick on a paused, free or excused day changes nothing and
-- tells nobody; an action ended since still takes its late tick for a day it was on; the last day of a finished month comes
-- right; two phones end with the newest tap. Own rows (5c2-*); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(12);

create function pg_temp.id(x text) returns uuid language sql as $$ select ('5c200000-0000-4000-8000-0000000000' || x)::uuid $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(p_user), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.tick(p_task text, p_day text, p_made text, p_done boolean default true) returns jsonb language sql as $$
  select public.set_task_done(pg_temp.id(p_task), p_day::date, p_done, gen_random_uuid(), p_made::timestamptz) $$;
create function pg_temp.close(p_user text, p_day text) returns text language sql as $$
  select private.close_member_day(pg_temp.id('a1'), pg_temp.id(p_user), p_day::date)::text $$;
create function pg_temp.status(p_user text, p_day text) returns text language sql as $$
  select status::text from public.day_results where user_id = pg_temp.id(p_user) and day = p_day::date $$;
create function pg_temp.told(p_user text) returns int language sql as $$
  select count(*)::int from public.notifications where user_id = pg_temp.id(p_user) and title = 'A missed day was undone' $$;

insert into auth.users (id, email) values (pg_temp.id('e1'), '5c2-1@example.test'), (pg_temp.id('e2'), '5c2-2@example.test');
update public.profiles set time_zone = 'Africa/Lagos' where id in (pg_temp.id('e1'), pg_temp.id('e2'));
insert into public.spaces (id, slug, name) values (pg_temp.id('a1'), '5c2-days', 'Sample Circle');
insert into public.space_settings (space_id) values (pg_temp.id('a1'));
insert into public.memberships (space_id, user_id, role, created_at) values
  (pg_temp.id('a1'), pg_temp.id('e1'), 'member', '2027-03-01 06:00+00'),
  (pg_temp.id('a1'), pg_temp.id('e2'), 'member', '2027-03-01 06:00+00');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  (pg_temp.id('b1'), pg_temp.id('a1'), pg_temp.id('e1'), '2027-03-01', 'health', 'Walk', 30, 'walks'),
  (pg_temp.id('b2'), pg_temp.id('a1'), pg_temp.id('e2'), '2027-03-01', 'health', 'Walk', 30, 'walks');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from, effective_to) values
  (pg_temp.id('c1'), pg_temp.id('a1'), pg_temp.id('e1'), pg_temp.id('b1'), 'Walk', '2027-03-10', null),
  (pg_temp.id('c2'), pg_temp.id('a1'), pg_temp.id('e2'), pg_temp.id('b2'), 'Walk', '2027-03-10', null);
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

select * from finish();
rollback;
