-- Dec-41: goal progress counts each tick's own amount ("Read 2 pages" adds 2 toward "Read 60
-- pages"); an action with no amount adds 1. save_goal takes the amount; a new version without one
-- keeps the previous amount. Own rows only (F-09).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(7);

select set_config('wmt.test_now', '2027-03-10 08:00+00', true);   -- 9am in Lagos
insert into auth.users (id, email) values ('d4100000-0000-4000-8000-0000000000e1', 'dec41-u1@example.test');
insert into public.spaces (id, slug, name) values ('d4100000-0000-4000-8000-0000000000a1', 'dec41-amounts', 'Amounts');
insert into public.space_settings (space_id) values ('d4100000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id) values ('d4100000-0000-4000-8000-0000000000a1', 'd4100000-0000-4000-8000-0000000000e1');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
select pg_temp.act_as('d4100000-0000-4000-8000-0000000000e1');

-- Two goals: "Read 60 pages" with "Read 2 pages" (amount 2), and "Walk" with no amount.
create temp table g as
select public.save_goal(jsonb_build_object('space_id', 'd4100000-0000-4000-8000-0000000000a1', 'month', '2027-03-01', 'pillar', 'learning',
  'title', 'Read the Seerah', 'target_value', 60, 'target_unit', 'pages',
  'actions', jsonb_build_array(jsonb_build_object('title', 'Read 2 pages', 'schedule', 'daily', 'anchor', 'any_time', 'amount', 2)))) as read_goal,
       public.save_goal(jsonb_build_object('space_id', 'd4100000-0000-4000-8000-0000000000a1', 'month', '2027-03-01', 'pillar', 'health',
  'title', 'Walk more', 'target_value', 20, 'target_unit', 'walks',
  'actions', jsonb_build_array(jsonb_build_object('title', 'Walk', 'schedule', 'daily', 'anchor', 'any_time')))) as walk_goal;

select results_eq($$ select title, amount::int from public.tasks where owner_id = 'd4100000-0000-4000-8000-0000000000e1' and builtin is null order by title $$,
  $$ values ('Read 2 pages', 2), ('Walk', 1) $$, 'the amount is saved; no amount means 1');

-- They start tomorrow (the 11th): tick both on the 11th and on the 12th.
select set_config('wmt.test_now', '2027-03-11 08:00+00', true);
select public.set_task_done(t.id, '2027-03-11', true, gen_random_uuid())
  from public.tasks t where t.owner_id = 'd4100000-0000-4000-8000-0000000000e1' and t.builtin is null;
select set_config('wmt.test_now', '2027-03-12 08:00+00', true);
select public.set_task_done(t.id, '2027-03-12', true, gen_random_uuid())
  from public.tasks t where t.owner_id = 'd4100000-0000-4000-8000-0000000000e1' and t.builtin is null;

select is((select ticks from public.my_goal_progress('d4100000-0000-4000-8000-0000000000a1', '2027-03-01') where goal_id = (select read_goal from g)), 4,
  'two ticks of "Read 2 pages" add 4 pages');
select is((select ticks from public.my_goal_progress('d4100000-0000-4000-8000-0000000000a1', '2027-03-01') where goal_id = (select walk_goal from g)), 2,
  'two ticks of an action with no amount add 2');

-- A new version written without an amount (as Plan the month's carry-over does) keeps it.
reset role;
insert into public.tasks (space_id, owner_id, goal_id, series_id, title, schedule, anchor, must, effective_from)
select space_id, owner_id, goal_id, series_id, title, schedule, anchor, must, '2027-03-20'
  from public.tasks where title = 'Read 2 pages' and owner_id = 'd4100000-0000-4000-8000-0000000000e1';
select is((select amount::int from public.tasks where title = 'Read 2 pages' and effective_from = '2027-03-20'), 2,
  'a new version without an amount keeps the previous one');

-- In April's window: an April goal with 3 a tick; edited without an amount it stays 3; edited to 4 it's 4.
select set_config('wmt.test_now', '2027-03-31 12:30+00', true);   -- 13:30 on the 31st in Lagos
select pg_temp.act_as('d4100000-0000-4000-8000-0000000000e1');
create temp table apr as
select public.save_goal(jsonb_build_object('space_id', 'd4100000-0000-4000-8000-0000000000a1', 'month', '2027-04-01', 'pillar', 'learning',
  'title', 'Read more', 'target_value', 90, 'target_unit', 'pages',
  'actions', jsonb_build_array(jsonb_build_object('title', 'Read 3 pages', 'schedule', 'daily', 'anchor', 'any_time', 'amount', 3)))) as id;
select public.save_goal(jsonb_build_object('id', (select id from apr), 'space_id', 'd4100000-0000-4000-8000-0000000000a1', 'month', '2027-04-01',
  'pillar', 'learning', 'title', 'Read more', 'target_value', 90, 'target_unit', 'pages',
  'actions', jsonb_build_array(jsonb_build_object('id', (select t.id from public.tasks t where t.goal_id = (select id from apr)),
                                                  'title', 'Read 3 pages after Fajr', 'schedule', 'daily', 'anchor', 'after_fajr'))));
select is((select amount::int from public.tasks where goal_id = (select id from apr)), 3, 'edited without an amount, it keeps 3');
select public.save_goal(jsonb_build_object('id', (select id from apr), 'space_id', 'd4100000-0000-4000-8000-0000000000a1', 'month', '2027-04-01',
  'pillar', 'learning', 'title', 'Read more', 'target_value', 90, 'target_unit', 'pages',
  'actions', jsonb_build_array(jsonb_build_object('id', (select t.id from public.tasks t where t.goal_id = (select id from apr)),
                                                  'title', 'Read 3 pages after Fajr', 'schedule', 'daily', 'anchor', 'after_fajr', 'amount', 4))));
select is((select amount::int from public.tasks where goal_id = (select id from apr)), 4, 'a changed amount is a change');

reset role;
select throws_ok($$ update public.tasks set amount = 0 where owner_id = 'd4100000-0000-4000-8000-0000000000e1' $$, '23514', null,
  'an amount is at least 1');

select * from finish();
rollback;
