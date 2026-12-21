-- KEEP-EXCUSED (second audit, #27, 22 Dec): keeping a goal for the next month copies the whole action, its
-- "Excused-days action" mark included. A sister in Lagos has three actions in March; the first is a MUST with every
-- field set and marked. She starts excused days on 31 March, back on 3 April, and keeps the goal for April.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(15);

insert into auth.users (id, email) values ('7b2e0000-0000-4000-8000-0000000000e1', 'keep-exc-1@example.test');
update public.profiles set gender = 'sister', time_zone = 'Africa/Lagos' where id = '7b2e0000-0000-4000-8000-0000000000e1';
insert into public.spaces (id, slug, name) values ('7b2e0000-0000-4000-8000-0000000000a1', 'keep-exc', 'KEEP-EXCUSED, disposable');
-- Scoring alone: no missed-day items and no blocking (D-05 has its own test).
insert into public.space_settings (space_id, miss_reflection_note, miss_buddy_note, blocked_day_is_missed)
values ('7b2e0000-0000-4000-8000-0000000000a1', false, false, false);
insert into public.memberships (space_id, user_id, created_at) values
  ('7b2e0000-0000-4000-8000-0000000000a1', '7b2e0000-0000-4000-8000-0000000000e1', '2027-03-30 12:00+00');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('7b2e0000-0000-4000-8000-0000000000b1', '7b2e0000-0000-4000-8000-0000000000a1', '7b2e0000-0000-4000-8000-0000000000e1',
   '2027-03-01', 'faith', 'Closer to the Quran', 30, 'pages');
insert into public.tasks (id, space_id, owner_id, goal_id, title, schedule, days, anchor, at_time, must, amount, target, excused, effective_from) values
  ('7b2e0000-0000-4000-8000-0000000000c1', '7b2e0000-0000-4000-8000-0000000000a1', '7b2e0000-0000-4000-8000-0000000000e1',
   '7b2e0000-0000-4000-8000-0000000000b1', 'Recite', 'days', '{0,1,2,3,4,5,6}', 'at_time', '06:30', true, 3, '15-20 mins', true, '2027-03-10'),
  ('7b2e0000-0000-4000-8000-0000000000c2', '7b2e0000-0000-4000-8000-0000000000a1', '7b2e0000-0000-4000-8000-0000000000e1',
   '7b2e0000-0000-4000-8000-0000000000b1', 'Listen', 'daily', null, 'any_time', null, false, 1, null, false, '2027-03-10'),
  ('7b2e0000-0000-4000-8000-0000000000c3', '7b2e0000-0000-4000-8000-0000000000a1', '7b2e0000-0000-4000-8000-0000000000e1',
   '7b2e0000-0000-4000-8000-0000000000b1', 'Dhikr', 'daily', null, 'evening', null, false, 1, null, false, '2027-03-10');

create function pg_temp.act() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"sub":"7b2e0000-0000-4000-8000-0000000000e1","role":"authenticated"}', true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.drain() returns void language plpgsql as $$
begin
  for v_pass in 1..20 loop
    perform private.enqueue_day_closes(private.rules_now(), 60, 500, '7b2e0000-0000-4000-8000-0000000000a1');
    exit when (private.process_day_close_batch(private.rules_now(), 500, '7b2e0000-0000-4000-8000-0000000000a1') ->> 'closed')::int = 0;
  end loop;
end $$;
-- An action without what makes a copy its own row.
create function pg_temp.fields(p public.tasks) returns jsonb language sql as $$
  select to_jsonb(p) - '{id,goal_id,effective_from,effective_to,created_at}'::text[] $$;
create temp table ids (goal uuid);
grant all on ids to authenticated;

-- 31 March, 1 pm in Lagos: the plan window is open. Excused days start; then Keep ----------------------
select pg_temp.at('2027-03-31 12:00+00');
select pg_temp.act();
select lives_ok($$ select public.start_excused('2027-04-03') $$, 'KEEP-EXCUSED-1: she starts excused days on 31 March, back on 3 April');
select lives_ok($$ insert into ids select (public.confirm_month_plan('7b2e0000-0000-4000-8000-0000000000a1', '2027-04-01',
  '[{"goal_id":"7b2e0000-0000-4000-8000-0000000000b1","decision":"keep"}]') ->> '7b2e0000-0000-4000-8000-0000000000b1')::uuid $$,
  'KEEP-EXCUSED-2: and keeps the goal for April');
reset role;

select is((select excused from public.tasks where goal_id = (select goal from ids) and title = 'Recite'), true,
  'KEEP-EXCUSED-3: April''s copy is still an "Excused-days action"');
select results_eq(
  $$ select pg_temp.fields(t) from public.tasks t where goal_id = (select goal from ids) order by title $$,
  $$ select pg_temp.fields(t) from public.tasks t where goal_id = '7b2e0000-0000-4000-8000-0000000000b1' order by title $$,
  'KEEP-EXCUSED-4: every field of every action is copied: the whole row, but its id, goal and dates');
select is((select count(*)::int from public.tasks where goal_id = (select goal from ids)
             and effective_from = '2027-04-01' and effective_to is null
             and id not in (select id from public.tasks where goal_id = '7b2e0000-0000-4000-8000-0000000000b1')), 3,
  'KEEP-EXCUSED-5: the copies are new rows from 1 April');
select pg_temp.act();
select lives_ok($$ select public.confirm_month_plan('7b2e0000-0000-4000-8000-0000000000a1', '2027-04-01',
  '[{"goal_id":"7b2e0000-0000-4000-8000-0000000000b1","decision":"keep"}]') $$, 'KEEP-EXCUSED-6: confirming twice is fine');
reset role;
select is((select count(*)::int from public.tasks where goal_id = (select goal from ids)), 3, 'KEEP-EXCUSED-7: and copies nothing again');

-- 1 April, inside her excused days ----------------------------------------------------------------------
select pg_temp.at('2027-04-01 13:00+00');
select pg_temp.act();
select is((select string_agg(x ->> 'title', ',') from jsonb_array_elements(public.my_day('7b2e0000-0000-4000-8000-0000000000a1') -> 'set_aside') x),
  'Recite', 'KEEP-EXCUSED-8: on 1 April her marked action is set aside');
select public.set_task_done(id, '2027-04-01', true, gen_random_uuid(), null)
  from public.tasks where goal_id = (select goal from ids) and title in ('Listen', 'Dhikr');
reset role;
select pg_temp.at('2027-04-01 22:05+00');
select pg_temp.drain();
select results_eq($$ select status::text, pct::int from public.day_results where user_id = '7b2e0000-0000-4000-8000-0000000000e1' and day = '2027-04-01' $$,
  $$ values ('perfect', 100) $$, 'KEEP-EXCUSED-9: 1 April closes perfect: the set-aside MUST is no missed MUST');

-- A new version of an action (a new time, no other key sent) goes through the same copy --------------------
select pg_temp.at('2027-04-02 08:00+00');
create temp table april as select t as a from public.tasks t where goal_id = (select goal from ids) and title = 'Recite';
select is(pg_temp.fields(private.task_copy(a, (a).goal_id, '2027-05-01')), pg_temp.fields(a), 'KEEP-EXCUSED-10: task_copy keeps every field')
  from april;
select is(pg_temp.fields(private.task_copy(a, (a).goal_id, '2027-05-01', '{"at_time":"07:15"}')),
          pg_temp.fields(a) || '{"at_time":"07:15:00"}', 'KEEP-EXCUSED-11: and changes only what it''s given')
  from april;
-- 1 May's plan, on 30 April: Keep, then Change the time in May's copy before it starts.
select pg_temp.at('2027-04-30 13:00+00');
select pg_temp.act();
create temp table may as select (public.confirm_month_plan('7b2e0000-0000-4000-8000-0000000000a1', '2027-05-01',
  jsonb_build_array(jsonb_build_object('goal_id', (select goal from ids), 'decision', 'change'))) ->> (select goal::text from ids))::uuid as goal;
select lives_ok($$ select public.save_goal(jsonb_build_object('id', (select goal from may), 'space_id', '7b2e0000-0000-4000-8000-0000000000a1',
  'month', '2027-05-01', 'pillar', 'faith', 'title', 'Closer to the Quran', 'target_value', 30, 'target_unit', 'pages', 'actions',
  (select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'schedule', schedule, 'days', days, 'anchor', anchor,
                                       'at_time', case when title = 'Recite' then '07:15' end, 'must', must))
     from public.tasks where goal_id = (select goal from may)))) $$, 'KEEP-EXCUSED-12: Change moves the time in May');
reset role;
select is((select pg_temp.fields(t) from public.tasks t where goal_id = (select goal from may) and title = 'Recite'),
  (select pg_temp.fields(a) || '{"at_time":"07:15:00"}' from april), 'KEEP-EXCUSED-13: the new version keeps every other field, the mark included');

-- The mark is a sister's only: a profile corrected to brother keeps the goal, without it ------------------
select set_config('wmt.gender_change', 'on', true);
update public.profiles set gender = 'brother' where id = '7b2e0000-0000-4000-8000-0000000000e1';
select pg_temp.at('2027-05-31 13:00+00');
select pg_temp.act();
select lives_ok($$ select public.confirm_month_plan('7b2e0000-0000-4000-8000-0000000000a1', '2027-06-01',
  jsonb_build_array(jsonb_build_object('goal_id', (select goal from may), 'decision', 'keep'))) $$,
  'KEEP-EXCUSED-14: Keep still works after a profile is corrected');
reset role;
select is((select count(*)::int from public.tasks t join public.goals g on g.id = t.goal_id
            where g.month = '2027-06-01' and t.owner_id = '7b2e0000-0000-4000-8000-0000000000e1' and not t.excused), 3,
  'KEEP-EXCUSED-15: and the copies carry no mark');

select * from finish();
rollback;
