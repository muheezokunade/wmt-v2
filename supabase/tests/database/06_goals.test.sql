-- D-01: goals and daily actions. Changes start tomorrow; history is kept; only the owner writes.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(22);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000f1', 'g1@example.test'),
  ('00000000-0000-0000-0000-0000000000f2', 'g2@example.test'),
  ('00000000-0000-0000-0000-0000000000f3', 'gx@example.test');
insert into public.spaces (id, slug, name) values ('00000000-0000-0000-0000-0000000000a9', 'goals-space', 'Goals');
insert into public.memberships (space_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000000a9', '00000000-0000-0000-0000-0000000000f1', 'member'),
  ('00000000-0000-0000-0000-0000000000a9', '00000000-0000-0000-0000-0000000000f2', 'member');
-- UTC keeps "today" predictable in the test.
update public.profiles set time_zone = 'UTC';

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated;

-- g1 sets up a goal for this month with two actions ---------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f1');

select lives_ok($$
  insert into ids values ('goal', public.save_goal(jsonb_build_object(
    'space_id', '00000000-0000-0000-0000-0000000000a9',
    'month', to_char(date_trunc('month', now() at time zone 'UTC'), 'YYYY-MM-DD'),
    'pillar', 'faith', 'title', 'Pray all five on time', 'why', 'Salah first',
    'target_value', 150, 'target_unit', 'prayers on time',
    'actions', jsonb_build_array(
      jsonb_build_object('title', 'Pray Fajr on time', 'schedule', 'daily', 'anchor', 'at_time', 'at_time', '05:24', 'must', true),
      jsonb_build_object('title', 'Read 2 pages of Qur''an', 'schedule', 'daily', 'anchor', 'after_fajr'))))) $$,
  'a member saves a goal with two daily actions');

select is((select count(*) from public.tasks), 2::bigint, 'both actions are stored');
select ok(
  (select bool_and(effective_from = (now() at time zone 'UTC')::date + 1) from public.tasks),
  'a new goal''s actions start tomorrow, member''s time');
select is((select count(*) from public.tasks where must), 1::bigint, 'the non-negotiable is marked MUST');

select throws_ok($$
  select public.save_goal(jsonb_build_object(
    'space_id', '00000000-0000-0000-0000-0000000000a9',
    'month', to_char(date_trunc('month', now() at time zone 'UTC'), 'YYYY-MM-DD'),
    'pillar', 'faith', 'title', 'Be better', 'target_value', 1, 'target_unit', 'x', 'actions', '[]'::jsonb)) $$,
  'P0001', 'needs_an_action', 'a goal needs at least one daily action');
select throws_ok($$
  select public.save_goal(jsonb_build_object(
    'space_id', '00000000-0000-0000-0000-0000000000a9',
    'month', to_char(date_trunc('month', now() at time zone 'UTC'), 'YYYY-MM-DD'),
    'pillar', 'faith', 'title', 'Read', 'target_unit', 'pages',
    'actions', jsonb_build_array(jsonb_build_object('title', 'Read', 'schedule', 'daily')))) $$,
  '23502', null, 'a goal needs a target (vague goals are refused, C7)');
select throws_ok($$
  select public.save_goal(jsonb_build_object(
    'space_id', '00000000-0000-0000-0000-0000000000a9',
    'month', to_char(date_trunc('month', now() at time zone 'UTC') - interval '1 month', 'YYYY-MM-DD'),
    'pillar', 'work', 'title', 'Ship the report', 'target_value', 1, 'target_unit', 'report',
    'actions', jsonb_build_array(jsonb_build_object('title', 'Write', 'schedule', 'daily')))) $$,
  'P0001', 'month_closed', 'last month can''t be changed');
select throws_ok(
  $$ insert into public.goals (space_id, owner_id, month, pillar, title, target_value, target_unit)
     values ('00000000-0000-0000-0000-0000000000a9', '00000000-0000-0000-0000-0000000000f1',
             date_trunc('month', now())::date, 'work', 'Direct', 1, 'x') $$,
  '42501', null, 'members can''t write goals directly, only through save_goal');
reset role;

-- Tasks that started in the past, to see what an edit does to them.
update public.tasks set effective_from = (now() at time zone 'UTC')::date - 5;

-- g1 edits: changes Fajr, removes the Qur'an action, adds a new one -------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f1');
select lives_ok($$
  select public.save_goal(jsonb_build_object(
    'id', (select id from ids where name = 'goal'),
    'space_id', '00000000-0000-0000-0000-0000000000a9',
    'month', to_char(date_trunc('month', now() at time zone 'UTC'), 'YYYY-MM-DD'),
    'pillar', 'faith', 'title', 'Pray all five on time, in the masjid when I can', 'why', 'Salah first',
    'target_value', 150, 'target_unit', 'prayers on time',
    'actions', jsonb_build_array(
      jsonb_build_object('id', (select id from public.tasks where title = 'Pray Fajr on time'),
                         'title', 'Pray Fajr on time', 'schedule', 'daily', 'anchor', 'at_time', 'at_time', '05:30', 'must', true),
      jsonb_build_object('title', 'Evening muhasabah', 'schedule', 'weekdays', 'anchor', 'evening')))) $$,
  'the member edits the goal');
reset role;

select results_eq(
  $$ select title, effective_to - (now() at time zone 'UTC')::date from public.tasks
      where effective_to is not null order by title $$,
  $$ values ('Pray Fajr on time'::text, 0), ('Read 2 pages of Qur''an'::text, 0) $$,
  'the changed and the removed actions still count today, then end');
select results_eq(
  $$ select title, effective_from - (now() at time zone 'UTC')::date from public.tasks
      where effective_to is null order by title $$,
  $$ values ('Evening muhasabah'::text, 1), ('Pray Fajr on time'::text, 1) $$,
  'the new versions start tomorrow');
select is(
  (select count(distinct series_id) from public.tasks where title = 'Pray Fajr on time'), 1::bigint,
  'both versions of the Fajr action are one series');
select is((select count(*) from public.goal_revisions), 1::bigint, 'the earlier version of the goal is kept');
select is(
  (select snapshot ->> 'title' from public.goal_revisions), 'Pray all five on time',
  'with its old title');

-- Saving again with no changes adds nothing.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f1');
select public.save_goal(jsonb_build_object(
  'id', (select id from ids where name = 'goal'),
  'space_id', '00000000-0000-0000-0000-0000000000a9',
  'month', to_char(date_trunc('month', now() at time zone 'UTC'), 'YYYY-MM-DD'),
  'pillar', 'faith', 'title', 'Pray all five on time, in the masjid when I can', 'why', 'Salah first',
  'target_value', 150, 'target_unit', 'prayers on time',
  'actions', (select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'schedule', schedule, 'days', days,
                                                  'anchor', anchor, 'at_time', to_char(at_time, 'HH24:MI'), 'must', must))
                from public.tasks where effective_to is null)));
reset role;
select is((select count(*) from public.tasks), 4::bigint, 'saving an unchanged goal adds no versions');

-- Others ---------------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f2');
select is_empty($$ select id from public.goals $$, 'another member doesn''t see my goals (Buddy Families come with D-07)');
select throws_ok($$ select public.drop_goal((select id from ids where name = 'goal')) $$,
  'P0001', 'goal_not_found', 'another member can''t drop my goal');
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000f3');
select throws_ok($$
  select public.save_goal(jsonb_build_object(
    'space_id', '00000000-0000-0000-0000-0000000000a9',
    'month', to_char(date_trunc('month', now() at time zone 'UTC'), 'YYYY-MM-DD'),
    'pillar', 'work', 'title', 'Not mine', 'target_value', 1, 'target_unit', 'x',
    'actions', jsonb_build_array(jsonb_build_object('title', 'x', 'schedule', 'daily')))) $$,
  '42501', 'not_a_member', 'someone outside the Space can''t add goals to it');
reset role;

-- Plan next month: keep the goal --------------------------------------------------------
insert into ids values ('plan', null);
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f1');
select lives_ok($$
  update ids set id = ((public.confirm_month_plan(
    '00000000-0000-0000-0000-0000000000a9',
    (date_trunc('month', now() at time zone 'UTC') + interval '1 month')::date,
    jsonb_build_array(jsonb_build_object('goal_id', (select id from ids where name = 'goal'), 'decision', 'keep'))
  ) ->> (select id::text from ids where name = 'goal'))::uuid) where name = 'plan' $$,
  'Keep copies the goal into next month');
reset role;
select ok(
  (select bool_and(t.effective_from = (date_trunc('month', now() at time zone 'UTC') + interval '1 month')::date)
     from public.tasks t where t.goal_id = (select id from ids where name = 'plan')),
  'its actions start on the 1st');
select is((select count(*) from public.tasks where goal_id = (select id from ids where name = 'plan')), 2::bigint,
  'with the actions in force on the 1st');

-- Drop ------------------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f1');
select lives_ok($$ select public.drop_goal((select id from ids where name = 'goal')) $$, 'the owner drops the goal');
reset role;
select ok(
  (select dropped_from = (now() at time zone 'UTC')::date + 1 from public.goals where id = (select id from ids where name = 'goal')),
  'a dropped goal stops counting from tomorrow');

select * from finish();
rollback;
