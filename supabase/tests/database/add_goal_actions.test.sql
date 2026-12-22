-- ADD-ACTION (Muheez, 22 Dec, #27): actions are added to a goal any day and count from the next day; nothing she
-- already has changes. e1 is a brother in Lagos; e2 is another member; e3 has left.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(23);

insert into auth.users (id, email) select ('adac0000-0000-4000-8000-0000000000e' || n)::uuid, 'add-' || n || '@example.test' from generate_series(1, 3) n;
update public.profiles set gender = 'brother', time_zone = 'Africa/Lagos' where id::text like 'adac0000-%';
insert into public.spaces (id, slug, name) values ('adac0000-0000-4000-8000-0000000000a1', 'add-action', 'ADD-ACTION, disposable');
insert into public.memberships (space_id, user_id, created_at, status)
select 'adac0000-0000-4000-8000-0000000000a1', ('adac0000-0000-4000-8000-0000000000e' || n)::uuid, '2027-02-01', case n when 3 then 'left' else 'active' end from generate_series(1, 3) n;
-- b1 this month; b2 dropped; b3 e2's; b4 last month's; b5 next month's; b6 of the member who left.
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit, dropped_from)
select ('adac0000-0000-4000-8000-0000000000b' || n)::uuid, 'adac0000-0000-4000-8000-0000000000a1', ('adac0000-0000-4000-8000-0000000000e' || o)::uuid, m::date, 'faith', 'Goal ' || n, 30, 'pages', d::date
  from (values (1, 1, '2027-03-01', null), (2, 1, '2027-03-01', '2027-03-10'), (3, 2, '2027-03-01', null), (4, 1, '2027-02-01', null),
               (5, 1, '2027-04-01', null), (6, 3, '2027-03-01', null)) v (n, o, m, d);
insert into public.tasks (id, space_id, owner_id, goal_id, title, must, effective_from) values
  ('adac0000-0000-4000-8000-0000000000c1', 'adac0000-0000-4000-8000-0000000000a1', 'adac0000-0000-4000-8000-0000000000e1',
   'adac0000-0000-4000-8000-0000000000b1', 'Read 2 pages', true, '2027-03-01');

create function pg_temp.act_as(p_n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'adac0000-0000-4000-8000-0000000000e' || p_n, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.add(p_goal int, p_actions jsonb) returns int language sql as $$
  select cardinality(public.add_goal_actions(('adac0000-0000-4000-8000-0000000000b' || p_goal)::uuid, p_actions)) $$;
-- Every action she has, without the ones a test added.
create function pg_temp.others() returns text language sql as $$
  select string_agg(t::text, '|' order by t.id) from public.tasks t where t.owner_id::text like 'adac0000-%' and t.title not in ('Listen', 'Dhikr', 'Walk') $$;
create temp table before as select pg_temp.others() as rows;
grant all on before to authenticated;

-- Mon 15 March 2027, 11 pm in Lagos: the window is shut.
select pg_temp.at('2027-03-15 22:00+00');
select pg_temp.act_as(1);
select throws_ok($$ select public.save_goal('{"id":"adac0000-0000-4000-8000-0000000000b1","space_id":"adac0000-0000-4000-8000-0000000000a1","month":"2027-03-01",
  "pillar":"faith","title":"Goal 1","target_value":30,"target_unit":"pages","actions":[{"id":"adac0000-0000-4000-8000-0000000000c1","title":"Read 2 pages","must":true},{"title":"Listen"}]}') $$,
  'edit_window_closed', 'ADD-ACTION-1: editing the goal still waits for the window');
select is(pg_temp.add(1, '[{"title":" Listen ","schedule":"days","days":[5,1,1],"anchor":"at_time","at_time":"18:30","must":true,"amount":2,"target":"20 mins"},{"title":"Dhikr"}]'), 2,
  'ADD-ACTION-2: she adds two actions herself');
reset role;
select results_eq($$ select title, schedule::text, days::int[], anchor::text, at_time::text, must, amount::int, target, one_off, effective_from, effective_to
    from public.tasks where goal_id = 'adac0000-0000-4000-8000-0000000000b1' and title in ('Listen', 'Dhikr') order by title desc $$,
  $$ values ('Listen', 'days', '{1,5}'::int[], 'at_time', '18:30:00', true, 2, '20 mins', false, '2027-03-16'::date, null::date),
            ('Dhikr', 'daily', null, 'any_time', null, false, 1, null, false, '2027-03-16'::date, null) $$,
  'ADD-ACTION-3: with what she chose, from tomorrow');
select is(pg_temp.others(), (select rows from before), 'ADD-ACTION-4: the action she had is exactly as it was');
select pg_temp.act_as(1);
select ok(public.my_day('adac0000-0000-4000-8000-0000000000a1')::text !~ 'Dhikr' and public.my_day('adac0000-0000-4000-8000-0000000000a1')::text ~ 'Read 2 pages',
  'ADD-ACTION-5: today has only the old one');
select pg_temp.at('2027-03-16 08:00+00');
select ok(public.my_day('adac0000-0000-4000-8000-0000000000a1')::text ~ 'Dhikr', 'ADD-ACTION-6: tomorrow has the new one');

-- Refused --------------------------------------------------------------------------------
select throws_ok($$ select pg_temp.add(1, '[{"title":"  dhikr "}]') $$, 'already_there', 'ADD-ACTION-7: the same action twice (a tap sent again)');
select throws_ok($$ select pg_temp.add(1, '[{"title":"Walk"},{"title":"walk"}]') $$, 'already_there', 'ADD-ACTION-8: or twice in one go');
select throws_ok($$ select pg_temp.add(1, '[{"title":"Walk"},{"id":"adac0000-0000-4000-8000-0000000000c1","title":"Read 1 page"}]') $$, '22023', 'only_new_actions',
  'ADD-ACTION-9: an action she has can''t be changed this way');
select throws_ok($$ select pg_temp.add(1, '[{"title":"Walk"},{"title":"x"}]') $$, '23514', null, 'ADD-ACTION-10: a name that''s too short');
select throws_ok($$ select pg_temp.add(1, '[{"title":"Walk","excused":true}]') $$, '42501', 'excused_sisters_only', 'ADD-ACTION-11: "Excused-days action" is for sisters');
select throws_ok($$ select pg_temp.add(1, '[]') $$, 'needs_an_action', 'ADD-ACTION-12: nothing to add');
select throws_ok($$ select pg_temp.add(2, '[{"title":"Walk"}]') $$, 'goal_not_found', 'ADD-ACTION-13: a dropped goal');
select throws_ok($$ select pg_temp.add(3, '[{"title":"Walk"}]') $$, 'goal_not_found', 'ADD-ACTION-14: another member''s goal');
select throws_ok($$ select pg_temp.add(4, '[{"title":"Walk"}]') $$, 'month_closed', 'ADD-ACTION-15: last month''s goal');
select pg_temp.act_as(3);
select throws_ok($$ select pg_temp.add(6, '[{"title":"Walk"}]') $$, '42501', 'not_a_member', 'ADD-ACTION-16: a member who has left');
reset role;
select is((select count(*)::int from public.tasks where owner_id::text like 'adac0000-%' and title ilike 'walk'), 0, 'ADD-ACTION-17: a refusal adds nothing, not even the good ones in the list');
select is(pg_temp.others(), (select rows from before), 'ADD-ACTION-18: and changes nothing');

-- The edges of the month -------------------------------------------------------------------
select pg_temp.act_as(1);
select is(pg_temp.add(5, '[{"title":"Walk"}]'), 1, 'ADD-ACTION-19: next month''s goal takes one now');
select is((select effective_from from public.tasks where goal_id = 'adac0000-0000-4000-8000-0000000000b5'), '2027-04-01', 'ADD-ACTION-20: from the 1st');
select pg_temp.at('2027-03-30 09:00+00');
select is(pg_temp.add(1, '[{"title":"Walk"}]'), 1, 'ADD-ACTION-21: the day before the last still leaves a day');
select pg_temp.at('2027-03-31 09:00+00');
select throws_ok($$ select pg_temp.add(1, '[{"title":"Fast"}]') $$, 'no_days_left', 'ADD-ACTION-22: the last day leaves none');
reset role;
select ok(not has_function_privilege('anon', 'public.add_goal_actions(uuid, jsonb)', 'execute'), 'ADD-ACTION-23: nobody signed out can call it');

select * from finish();
rollback;
