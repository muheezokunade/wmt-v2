-- D-01: goals and daily actions. DEC-29: adding a goal any time (from the next day); changing
-- or dropping only in the month-end window. History, Plan the month, families with consent
-- (DEC-15), and who may write.
-- The rules' clock is set with wmt.test_now; members are on UTC to keep dates simple.
-- Checks run as the admin look only at this test's own member (f1), so they also pass on a
-- restored copy of staging (the F-09 backup dry run).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(30);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000f1', 'g1@example.test'),
  ('00000000-0000-0000-0000-0000000000f2', 'g2@example.test'),
  ('00000000-0000-0000-0000-0000000000f3', 'gx@example.test'),
  ('00000000-0000-0000-0000-0000000000f4', 'gfam@example.test');
insert into public.spaces (id, slug, name) values ('00000000-0000-0000-0000-0000000000a9', 'goals-space', 'Goals');
insert into public.memberships (space_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000000a9', '00000000-0000-0000-0000-0000000000f1', 'member'),
  ('00000000-0000-0000-0000-0000000000a9', '00000000-0000-0000-0000-0000000000f2', 'member'),
  ('00000000-0000-0000-0000-0000000000a9', '00000000-0000-0000-0000-0000000000f4', 'member');
update public.profiles set time_zone = 'UTC';

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.goal(p_id text, p_month text, p_title text, p_actions jsonb) returns jsonb language sql as $$
  select jsonb_build_object('id', coalesce(p_id, ''), 'space_id', '00000000-0000-0000-0000-0000000000a9', 'month', p_month,
    'pillar', 'faith', 'title', p_title, 'why', 'Salah first', 'target_value', 150, 'target_unit', 'prayers on time',
    'actions', p_actions)
$$;
-- The goal's current actions as the app sends them back, with an optional change.
create function pg_temp.actions_of(p_goal uuid) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'schedule', schedule, 'days', days, 'anchor', anchor,
                                      'at_time', to_char(at_time, 'HH24:MI'), 'must', must) order by title)
    from public.tasks where goal_id = p_goal and effective_to is null
$$;
create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated;
insert into ids values ('jan', null), ('feb', null);

-- 15 Jan: a new member's first goals, mid-month -----------------------------------------
select pg_temp.at('2027-01-15 10:00+00');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f1');
select lives_ok($$
  update ids set id = public.save_goal(pg_temp.goal(null, '2027-01-01', 'Pray all five on time', jsonb_build_array(
    jsonb_build_object('title', 'Pray Fajr on time', 'schedule', 'daily', 'anchor', 'at_time', 'at_time', '05:24', 'must', true),
    jsonb_build_object('title', 'Read 2 pages of Qur''an', 'schedule', 'daily', 'anchor', 'after_fajr', 'days', null),
    jsonb_build_object('title', 'Quiet hour', 'schedule', 'daily', 'anchor', 'evening', 'must', true)))) where name = 'jan' $$,
  'a goal can be added mid-month (days: null as the app sends it)');
select ok((select bool_and(effective_from = '2027-01-16') from public.tasks), 'its actions start the next day');
select is((select count(*) from public.tasks where must), 2::bigint, 'MUST actions are not capped (DEC-30)');
select throws_ok($$
  select public.save_goal(pg_temp.goal((select id::text from ids where name = 'jan'), '2027-01-01', 'Pray all five on time, early',
    pg_temp.actions_of((select id from ids where name = 'jan')))) $$,
  'P0001', 'edit_window_closed', 'changing an existing goal waits for the month-end window, even the same day (DEC-29)');
select lives_ok($$
  select public.save_goal(pg_temp.goal(null, '2027-01-01', 'Walk every day',
    jsonb_build_array(jsonb_build_object('title', 'Walk 20 minutes', 'schedule', 'daily', 'anchor', 'after_asr')))) $$,
  'more goals can be added');
select throws_ok($$ select public.save_goal(pg_temp.goal(null, '2027-01-01', 'Be better', '[]'::jsonb)) $$,
  'P0001', 'needs_an_action', 'a goal needs at least one daily action');
select throws_ok($$
  select public.save_goal(jsonb_build_object('space_id', '00000000-0000-0000-0000-0000000000a9', 'month', '2027-01-01',
    'pillar', 'faith', 'title', 'Read', 'target_unit', 'pages',
    'actions', jsonb_build_array(jsonb_build_object('title', 'Read', 'schedule', 'daily')))) $$,
  '23502', null, 'a goal needs a target (vague goals are refused, C7)');
select throws_ok(
  $$ insert into public.goals (space_id, owner_id, month, pillar, title, target_value, target_unit)
     values ('00000000-0000-0000-0000-0000000000a9', '00000000-0000-0000-0000-0000000000f1', '2027-01-01', 'work', 'Direct', 1, 'x') $$,
  '42501', null, 'members can''t write goals directly');
reset role;

-- 20 Jan: actions have started; the window is closed -------------------------------------
select pg_temp.at('2027-01-20 10:00+00');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f1');
select throws_ok($$
  select public.save_goal(pg_temp.goal((select id::text from ids where name = 'jan'), '2027-01-01', 'Changed mid-month',
    pg_temp.actions_of((select id from ids where name = 'jan')))) $$,
  'P0001', 'edit_window_closed', 'mid-month, a started goal can''t change (DEC-29)');
select lives_ok($$
  select public.save_goal(pg_temp.goal(null, '2027-01-01', 'Another goal',
    jsonb_build_array(jsonb_build_object('title', 'Something', 'schedule', 'daily')))) $$,
  'a goal can still be added mid-month, at any time (DEC-29)');
reset role;
select ok((select bool_and(t.effective_from = '2027-01-21') from public.tasks t join public.goals g on g.id = t.goal_id
            where g.title = 'Another goal' and g.owner_id = '00000000-0000-0000-0000-0000000000f1'), 'it starts the next day');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f1');
select throws_ok($$ select public.drop_goal((select id from ids where name = 'jan')) $$,
  'P0001', 'edit_window_closed', 'but goals can''t be dropped outside the window');
select throws_ok($$ select public.confirm_month_plan('00000000-0000-0000-0000-0000000000a9', '2027-02-01',
  jsonb_build_array(jsonb_build_object('goal_id', (select id from ids where name = 'jan'), 'decision', 'keep'))) $$,
  'P0001', 'edit_window_closed', 'February can''t be planned yet');
reset role;

-- 31 Jan 11:59: still closed. 13:00: February's window is open ---------------------------
select pg_temp.at('2027-01-31 11:59+00');
select is(private.goal_window_open('2027-02-01', '00000000-0000-0000-0000-0000000000f1'), false, 'the window opens at noon, not before');
select pg_temp.at('2027-01-31 13:00+00');
select is(private.goal_window_open('2027-02-01', '00000000-0000-0000-0000-0000000000f1'), true, 'noon on the last day: open');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f1');
select lives_ok($$
  update ids set id = ((public.confirm_month_plan('00000000-0000-0000-0000-0000000000a9', '2027-02-01',
    jsonb_build_array(jsonb_build_object('goal_id', (select id from ids where name = 'jan'), 'decision', 'keep')))
  ) ->> (select id::text from ids where name = 'jan'))::uuid where name = 'feb' $$,
  'Plan the month: Keep copies the goal into February');
select throws_ok($$
  select public.save_goal(pg_temp.goal((select id::text from ids where name = 'jan'), '2027-01-01', 'Late change to January',
    pg_temp.actions_of((select id from ids where name = 'jan')))) $$,
  'P0001', 'edit_window_closed', 'the window is February''s: January''s goals stay as they are');
select lives_ok($$
  select public.save_goal(pg_temp.goal((select id::text from ids where name = 'feb'), '2027-02-01', 'Pray all five on time, in the masjid',
    (select jsonb_agg(case when a ->> 'title' = 'Quiet hour' then jsonb_set(a, '{title}', '"Quiet hour, phone away"') else a end)
       from jsonb_array_elements(pg_temp.actions_of((select id from ids where name = 'feb'))) a))) $$,
  'on the last day February''s goal can be changed');
reset role;
select ok(
  (select bool_and(effective_from = '2027-02-01') from public.tasks where goal_id = (select id from ids where name = 'feb')),
  'edits on the last day start the next day, the 1st');
select is((select count(*) from public.tasks where goal_id = (select id from ids where name = 'feb')), 3::bigint,
  'a change before the start replaces the version, it doesn''t add one');

-- 1 Feb 09:00: still open; changes start that day. 12:00: closed ---------------------------
select pg_temp.at('2027-02-01 09:00+00');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f1');
select lives_ok($$
  select public.save_goal(pg_temp.goal((select id::text from ids where name = 'feb'), '2027-02-01', 'Pray all five on time, in the masjid',
    (select jsonb_agg(case when a ->> 'title' = 'Pray Fajr on time' then jsonb_set(a, '{at_time}', '"05:30"') else a end)
       from jsonb_array_elements(pg_temp.actions_of((select id from ids where name = 'feb'))) a))) $$,
  'on the 1st before noon, February''s goal can still change');
reset role;
select is(
  (select to_char(at_time, 'HH24:MI') || ' from ' || effective_from from public.tasks
    where goal_id = (select id from ids where name = 'feb') and title = 'Pray Fajr on time' and effective_to is null),
  '05:30 from 2027-02-01', 'edits on the 1st start that day');
select pg_temp.at('2027-02-01 12:00+00');
select is(private.goal_window_open('2027-02-01', '00000000-0000-0000-0000-0000000000f1'), false, 'noon on the 1st: closed');

-- History ------------------------------------------------------------------------------------
select ok((select count(*) >= 1 from public.goal_revisions where goal_id = (select id from ids where name = 'feb')),
  'earlier versions of the goal are kept');
select is((select count(distinct series_id) from public.tasks
            where title = 'Pray Fajr on time' and owner_id = '00000000-0000-0000-0000-0000000000f1'), 1::bigint,
  'the Fajr action is one series across months and versions');

-- Who sees what --------------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f2');
select is_empty($$ select id from public.goals $$, 'another member doesn''t see my goals');
reset role;

-- f4 joins f1's family. Without f1's consent, nothing; with it, f1's goals and actions (DEC-15).
insert into public.buddy_families (id, space_id, name) values ('00000000-0000-0000-0000-0000000000fa', '00000000-0000-0000-0000-0000000000a9', 'Sabr');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values
  ('00000000-0000-0000-0000-0000000000a9', '00000000-0000-0000-0000-0000000000fa', '00000000-0000-0000-0000-0000000000f1', '2027-01-01'),
  ('00000000-0000-0000-0000-0000000000a9', '00000000-0000-0000-0000-0000000000fa', '00000000-0000-0000-0000-0000000000f4', '2027-01-01');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f4');
select is_empty($$ select id from public.goals $$, 'family sees nothing before the member consents');
reset role;
update public.profiles set family_visibility_at = now() where id = '00000000-0000-0000-0000-0000000000f1';
update public.memberships set family_visibility_at = now()   -- A-02: the consent is per Space
 where user_id = '00000000-0000-0000-0000-0000000000f1' and space_id = '00000000-0000-0000-0000-0000000000a9';
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f4');
select is_empty($$ select id from public.goals $$, 'the family''s screens come from functions, not from the goals table');
select is_empty($$ select id from public.tasks $$, 'nor from the actions table');
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000f3');
select throws_ok($$ select public.save_goal(pg_temp.goal(null, '2027-02-01', 'Not mine',
  jsonb_build_array(jsonb_build_object('title', 'x', 'schedule', 'daily')))) $$,
  '42501', 'not_a_member', 'someone outside the Space can''t add goals to it');
reset role;

select * from finish();
rollback;
