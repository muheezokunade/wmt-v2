-- GOAL-REF (Reviewer, #27, 19 Dec 16:50): an action's daily target ("15-20 mins"). Set with save_goal, edited any day
-- with set_action_target, carried to a new version and to next month's copy. The export columns exist. Synthetic data;
-- rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(15);

insert into auth.users (id, email) values
  ('6a1f0000-0000-4000-8000-0000000000f1', 'goalref-1@example.test'),
  ('6a1f0000-0000-4000-8000-0000000000f2', 'goalref-2@example.test');
insert into public.spaces (id, slug, name) values ('6a1f0000-0000-4000-8000-0000000000a9', 'goal-ref-space', 'GOAL-REF, disposable');
insert into public.memberships (space_id, user_id, role) values
  ('6a1f0000-0000-4000-8000-0000000000a9', '6a1f0000-0000-4000-8000-0000000000f1', 'member'),
  ('6a1f0000-0000-4000-8000-0000000000a9', '6a1f0000-0000-4000-8000-0000000000f2', 'member');
update public.profiles set time_zone = 'UTC' where id::text like '6a1f0000-%';

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.goal(p_id text, p_month text, p_actions jsonb) returns jsonb language sql as $$
  select jsonb_build_object('id', coalesce(p_id, ''), 'space_id', '6a1f0000-0000-4000-8000-0000000000a9', 'month', p_month,
    'pillar', 'faith', 'title', 'Consistent night prayer', 'why', '', 'target_value', 30, 'target_unit', 'nights', 'actions', p_actions) $$;
-- The goal's open actions as an older app sends them back (no target key).
create function pg_temp.actions_of(p_goal uuid) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'schedule', schedule, 'days', days, 'anchor', anchor,
                                      'at_time', to_char(at_time, 'HH24:MI'), 'must', must) order by title)
    from public.tasks where goal_id = p_goal and effective_to is null $$;
create function pg_temp.target(p_goal uuid, p_title text) returns text language sql as $$
  select target from public.tasks where goal_id = p_goal and title = p_title and effective_to is null $$;
create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated;
insert into ids values ('jan', null), ('feb', null);

select has_column('migration', 'old_goals', 'goal_ref', 'GOAL-REF: the export''s goal column is there');
select has_column('migration', 'old_goals', 'daily_target', 'GOAL-REF: and its daily target column');

-- 15 Jan: a goal with two actions, one with a daily target.
select pg_temp.at('2027-01-15 10:00+00');
select pg_temp.act_as('6a1f0000-0000-4000-8000-0000000000f1');
update ids set id = public.save_goal(pg_temp.goal(null, '2027-01-01', jsonb_build_array(
  jsonb_build_object('title', 'Pray Qiyaam', 'schedule', 'daily', 'anchor', 'evening', 'target', '  15-20    mins '),
  jsonb_build_object('title', 'Read before bed', 'schedule', 'daily', 'anchor', 'evening')))) where name = 'jan';
reset role;
select is(pg_temp.target((select id from ids where name = 'jan'), 'Pray Qiyaam'), '15-20 mins',
  'GOAL-REF: save_goal keeps a daily target, trimmed and with spaces collapsed');
select is(pg_temp.target((select id from ids where name = 'jan'), 'Read before bed'), null, 'GOAL-REF: an action without one has none');

-- 20 Jan: the goal is locked, but the target can still change, from today.
select pg_temp.at('2027-01-20 10:00+00');
select pg_temp.act_as('6a1f0000-0000-4000-8000-0000000000f1');
select is(public.set_action_target((select id from public.tasks where title = 'Pray Qiyaam'), '20 mins'), '20 mins',
  'GOAL-REF: set_action_target works mid-month');
select is(public.set_action_target((select id from public.tasks where title = 'Read before bed'), repeat('x', 80)), repeat('x', 60),
  'GOAL-REF: a target over 60 characters is cut to 60');
select is(public.set_action_target((select id from public.tasks where title = 'Read before bed'), '   '), null,
  'GOAL-REF: an empty target clears it');
reset role;
select is((select count(*)::int from public.tasks where goal_id = (select id from ids where name = 'jan')), 2,
  'GOAL-REF: changing a target adds no version');
select pg_temp.act_as('6a1f0000-0000-4000-8000-0000000000f2');
select throws_ok($$ select public.set_action_target((select id from public.tasks where title = 'Pray Qiyaam'), 'mine') $$, 'P0002', null,
  'GOAL-REF: no one else can set her action''s target');
reset role;
select throws_ok($$ insert into public.tasks (space_id, owner_id, goal_id, title, effective_from, target)
  values ('6a1f0000-0000-4000-8000-0000000000a9', '6a1f0000-0000-4000-8000-0000000000f1', (select id from ids where name = 'jan'),
          'Too long', '2027-01-20', repeat('y', 61)) $$, '23514', null, 'GOAL-REF: the column holds at most 60 characters');

-- 31 Jan 13:00: Keep copies the goal into February, targets included.
select pg_temp.at('2027-01-31 13:00+00');
select pg_temp.act_as('6a1f0000-0000-4000-8000-0000000000f1');
update ids set id = ((public.confirm_month_plan('6a1f0000-0000-4000-8000-0000000000a9', '2027-02-01',
  jsonb_build_array(jsonb_build_object('goal_id', (select id from ids where name = 'jan'), 'decision', 'keep')))
  ) ->> (select id::text from ids where name = 'jan'))::uuid where name = 'feb';
reset role;
select is(pg_temp.target((select id from ids where name = 'feb'), 'Pray Qiyaam'), '20 mins',
  'GOAL-REF: next month''s copy keeps the daily target');

-- 1 Feb 09:00: a change makes a new version; the target goes with it (the app sent none).
select pg_temp.at('2027-02-01 09:00+00');
select pg_temp.act_as('6a1f0000-0000-4000-8000-0000000000f1');
select lives_ok($$ select public.save_goal(pg_temp.goal((select id::text from ids where name = 'feb'), '2027-02-01',
  (select jsonb_agg(case when a ->> 'title' = 'Pray Qiyaam' then jsonb_set(a, '{anchor}', '"after_isha"') else a end)
     from jsonb_array_elements(pg_temp.actions_of((select id from ids where name = 'feb'))) a))) $$,
  'GOAL-REF: February''s Qiyaam moves to after Isha');
reset role;
select is((select target || ' / ' || anchor from public.tasks
            where goal_id = (select id from ids where name = 'feb') and title = 'Pray Qiyaam' and effective_to is null),
  '20 mins / after_isha', 'GOAL-REF: the new version carries the target over');

-- The same goal saved with only a new target: edited in place, no new version.
select pg_temp.act_as('6a1f0000-0000-4000-8000-0000000000f1');
create temp table feb_before as select count(*) as n from public.tasks where goal_id = (select id from ids where name = 'feb');
select lives_ok($$ select public.save_goal(pg_temp.goal((select id::text from ids where name = 'feb'), '2027-02-01',
  (select jsonb_agg(case when a ->> 'title' = 'Pray Qiyaam' then a || '{"target":"25 mins"}' else a end)
     from jsonb_array_elements(pg_temp.actions_of((select id from ids where name = 'feb'))) a))) $$,
  'GOAL-REF: the goal saves with only a new target');
reset role;
select is((select pg_temp.target((select id from ids where name = 'feb'), 'Pray Qiyaam') || ' / '
          || ((select count(*) from public.tasks where goal_id = (select id from ids where name = 'feb')) = (select n from feb_before))::text),
  '25 mins / true', 'GOAL-REF: only the target changed, in place, with no new version');

select * from finish();
rollback;
