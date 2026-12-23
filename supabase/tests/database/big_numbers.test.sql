-- BIG-NUMBERS (20270222690000): a target up to 100,000,000 and a tick up to 1,000,000 are saved, added up over a whole month,
-- carried to the next one, changed by request and read back, with no error at the top. Made-up people only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(24);

select set_config('wmt.test_now', '2027-02-28 12:30+00', true);   -- 1:30pm on the last day of February in Lagos: March's window
insert into auth.users (id, email) values
  ('b1600000-0000-4000-8000-0000000000e1', 'big-1@example.test'), ('b1600000-0000-4000-8000-0000000000e2', 'big-2@example.test');
insert into public.spaces (id, slug, name) values ('b1600000-0000-4000-8000-0000000000a1', 'big-numbers', 'Big numbers');
insert into public.space_settings (space_id) values ('b1600000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id, role) values
  ('b1600000-0000-4000-8000-0000000000a1', 'b1600000-0000-4000-8000-0000000000e1', 'member'),
  ('b1600000-0000-4000-8000-0000000000a1', 'b1600000-0000-4000-8000-0000000000e2', 'owner');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.goal(p_title text, p_target bigint, p_actions jsonb, p_id text default '') returns uuid language sql as $$
  select public.save_goal(jsonb_build_object('id', p_id, 'space_id', 'b1600000-0000-4000-8000-0000000000a1', 'month', '2027-03-01',
    'pillar', 'health', 'title', p_title, 'target_value', p_target, 'target_unit', 'steps', 'actions', p_actions)) $$;
create function pg_temp.action(p_title text, p_amount bigint, p_id text default '') returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'title', p_title, 'schedule', 'daily', 'anchor', 'any_time', 'must', false, 'amount', p_amount) $$;
create function pg_temp.ticks(p_goal uuid) returns integer language sql as $$
  select ticks from public.my_goal_progress('b1600000-0000-4000-8000-0000000000a1', '2027-03-01') where goal_id = p_goal $$;

select pg_temp.act_as('b1600000-0000-4000-8000-0000000000e1');
create temp table g as
select pg_temp.goal('Walk 300,000 steps', 300000, jsonb_build_array(pg_temp.action('Walk 10,000 steps', 10000))) as walk,
       pg_temp.goal('The most there can be', 100000000,
         (select jsonb_agg(pg_temp.action('Put away ' || n, 1000000)) from generate_series(1, 4) n)) as top;
select is((select target_value from public.goals where id = (select walk from g)), 300000, '300,000 steps is saved');
select is((select amount from public.tasks where goal_id = (select walk from g)), 10000, 'a tick that counts as 10,000 is saved');
select is((select target_value from public.goals where id = (select top from g)), 100000000, 'the top target is saved');
select is((select sum(amount) from public.tasks where goal_id = (select top from g)), 4000000::bigint, 'and four ticks of 1,000,000');
select throws_ok($$ select pg_temp.goal('One too many', 100000001, jsonb_build_array(pg_temp.action('Walk', 1))) $$, '23514', null, 'one more than the top target is refused');
select throws_ok($$ select pg_temp.goal('One too many', 5, jsonb_build_array(pg_temp.action('Walk', 1000001))) $$, '23514', null, 'one more than the top tick is refused');
select throws_ok($$ select pg_temp.goal('None', 0, jsonb_build_array(pg_temp.action('Walk', 1))) $$, '23514', null, 'a target of 0 is still refused');

-- Edited: a bigger amount is a change; the same one sent again isn't.
select pg_temp.goal('Walk 300,000 steps', 500000, jsonb_build_array(pg_temp.action('Walk 10,000 steps', 40000, (select id::text from public.tasks where goal_id = (select walk from g)))), (select walk::text from g));
select is((select max(amount) from public.tasks where goal_id = (select walk from g)), 40000, 'an amount above 32,767, edited');
select is((select target_value from public.goals where id = (select walk from g)), 500000, 'with its target');

-- Every day of March ticked: 31 ticks at the top, on four actions. Written straight in, past the day's lock.
reset role;
alter table public.task_days disable trigger user;
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select t.space_id, t.id, t.owner_id, d::date, true, now(), gen_random_uuid()
  from public.tasks t, generate_series('2027-03-01'::date, '2027-03-31', '1 day') d
 where t.owner_id = 'b1600000-0000-4000-8000-0000000000e1' and t.builtin is null and t.goal_id in ((select walk from g), (select top from g));
select set_config('wmt.test_now', '2027-03-20 09:00+00', true);
select pg_temp.act_as('b1600000-0000-4000-8000-0000000000e1');
select is(pg_temp.ticks((select walk from g)), 1240000, '31 ticks of 40,000');
select is(pg_temp.ticks((select top from g)), 124000000, '31 days of four ticks of 1,000,000');

-- The month's recap and the year: "hit" is 80% or more. In integers both sides of it are too big.
create temp table recap as select e ->> 'title' as title, (e ->> 'progress')::bigint as progress, (e ->> 'pct')::int as pct, (e ->> 'hit')::boolean as hit
  from jsonb_array_elements(public.month_recap('b1600000-0000-4000-8000-0000000000a1', '2027-03-01') -> 'goals') e;
select results_eq($$ select title, progress, pct, hit from recap order by progress $$,
  $$ values ('Walk 300,000 steps', 1240000::bigint, 100, true), ('The most there can be', 124000000::bigint, 100, true) $$, 'the recap has both, and both are hit');
select is((public.wrapped('b1600000-0000-4000-8000-0000000000a1', 2027) ->> 'goals_hit')::int, 2, 'the year counts both as hit');
reset role;
update public.task_days d set done = false from public.tasks t
 where t.id = d.task_id and t.goal_id = (select top from g) and (t.title <> 'Put away 1' or d.day > '2027-03-03');
select pg_temp.act_as('b1600000-0000-4000-8000-0000000000e1');
select is((select (e ->> 'pct') || ' ' || (e ->> 'hit') from jsonb_array_elements(public.month_recap('b1600000-0000-4000-8000-0000000000a1', '2027-03-01') -> 'goals') e
            where e ->> 'title' = 'The most there can be'), '3 false', '3,000,000 of 100,000,000 is 3%, and not hit');
select is((public.wrapped('b1600000-0000-4000-8000-0000000000a1', 2027) ->> 'goals_hit')::int, 1, 'nor in the year');

-- More than an integer holds (it takes more actions than anyone has): the top of it, not an error.
reset role;
insert into public.tasks (space_id, owner_id, goal_id, title, schedule, anchor, must, amount, effective_from)
select space_id, owner_id, id, 'Far too many ' || n, 'daily', 'any_time', false, 1000000, '2027-03-01'
  from public.goals, generate_series(1, 80) n where id = (select top from g);
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select t.space_id, t.id, t.owner_id, d::date, true, now(), gen_random_uuid() from public.tasks t, generate_series('2027-03-01'::date, '2027-03-31', '1 day') d where t.title like 'Far too many %';
select pg_temp.act_as('b1600000-0000-4000-8000-0000000000e1');
select is(pg_temp.ticks((select top from g)), 2147483647, 'past the top of an integer, progress stays there');
select lives_ok($$ select public.month_recap('b1600000-0000-4000-8000-0000000000a1', '2027-03-01'), public.wrapped('b1600000-0000-4000-8000-0000000000a1', 2027) $$, 'and the recap and the year still open');
reset role;
delete from public.tasks where title like 'Far too many %';
alter table public.task_days enable trigger user;

-- New actions in the month, and a change asked for and approved.
select pg_temp.act_as('b1600000-0000-4000-8000-0000000000e1');
select lives_ok($$ select public.add_goal_actions((select walk from g), jsonb_build_array(pg_temp.action('Run', 50000) - 'id')) $$, 'a new action that counts as 50,000 is added');
select is((select amount from public.tasks where title = 'Run'), 50000, 'with its amount');
select throws_ok($$ select public.request_action_change((select id from public.tasks where title = 'Put away 2'), 'edit', '{"amount": 1000001}', 'A reason that is long enough') $$,
  '22023', 'bad_change', 'a change to more than the top is refused');
create temp table r as select public.request_action_change((select id from public.tasks where title = 'Put away 2'), 'edit', '{"amount": 750000}', 'A reason that is long enough') as id;
grant select on r to authenticated;
select pg_temp.act_as('b1600000-0000-4000-8000-0000000000e2');
select lives_ok($$ select public.decide_action_request((select id from r), true, null) $$, 'a change to 750,000 is approved');
reset role;
select is((select amount from public.tasks where title = 'Put away 2' and effective_from = '2027-03-21'), 750000, 'and counts from the next day');

-- Carried to April as they are.
select set_config('wmt.test_now', '2027-03-31 12:30+00', true);
select pg_temp.act_as('b1600000-0000-4000-8000-0000000000e1');
select lives_ok($$ select public.confirm_month_plan('b1600000-0000-4000-8000-0000000000a1', '2027-04-01',
  (select jsonb_agg(jsonb_build_object('goal_id', id, 'decision', 'keep')) from public.goals where owner_id = 'b1600000-0000-4000-8000-0000000000e1' and month = '2027-03-01')) $$, 'both goals are kept for April');
select results_eq($$ select g.target_value, max(t.amount) from public.goals g join public.tasks t on t.goal_id = g.id
                      where g.owner_id = 'b1600000-0000-4000-8000-0000000000e1' and g.month = '2027-04-01' group by g.id, g.target_value order by 1 $$,
  $$ values (500000, 50000), (100000000, 1000000) $$, 'with their targets and their ticks');

select * from finish();
rollback;
