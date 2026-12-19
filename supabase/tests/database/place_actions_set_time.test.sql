-- PLACE-ACTIONS (Reviewer, 19 Dec): a member sets when she usually does an action (its time of day), from today.
-- It changes only anchor / at_time, on today's version and any later one of the same action; never the title,
-- schedule, MUST, amount, the day's ticks or the day's score. Only her own actions; built-in prayers keep their times.
-- Synthetic data; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(17);

insert into auth.users (id, email) values
  ('94d00000-0000-4000-8000-0000000000e1', 'pa-u1@example.test'),
  ('94d00000-0000-4000-8000-0000000000e2', 'pa-u2@example.test');
update public.profiles set time_zone = 'Africa/Lagos' where id::text like '94d00000-%';
insert into public.spaces (id, slug, name) values ('94d00000-0000-4000-8000-0000000000a1', 'pa-place', 'PLACE-ACTIONS, disposable');
insert into public.space_settings (space_id) values ('94d00000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id) values
  ('94d00000-0000-4000-8000-0000000000a1', '94d00000-0000-4000-8000-0000000000e1'),
  ('94d00000-0000-4000-8000-0000000000a1', '94d00000-0000-4000-8000-0000000000e2');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('94d00000-0000-4000-8000-0000000000b1', '94d00000-0000-4000-8000-0000000000a1', '94d00000-0000-4000-8000-0000000000e1',
   '2027-03-01', 'health', 'Health', 30, 'days');
-- Her "Gym workout": an old version that ended on the 9th, and today's (any time, as the move brought it across).
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, anchor, must, effective_from, effective_to) values
  ('94d00000-0000-4000-8000-0000000000c0', '94d00000-0000-4000-8000-0000000000a1', '94d00000-0000-4000-8000-0000000000e1',
   '94d00000-0000-4000-8000-0000000000b1', '94d00000-0000-4000-8000-0000000000d1', 'Gym workout', 'any_time', false, '2027-03-01', '2027-03-09'),
  ('94d00000-0000-4000-8000-0000000000c1', '94d00000-0000-4000-8000-0000000000a1', '94d00000-0000-4000-8000-0000000000e1',
   '94d00000-0000-4000-8000-0000000000b1', '94d00000-0000-4000-8000-0000000000d1', 'Gym workout', 'any_time', true, '2027-03-10', null),
  ('94d00000-0000-4000-8000-0000000000c2', '94d00000-0000-4000-8000-0000000000a1', '94d00000-0000-4000-8000-0000000000e1',
   '94d00000-0000-4000-8000-0000000000b1', '94d00000-0000-4000-8000-0000000000d2', 'Do Istighfar', 'any_time', false, '2027-03-10', null);
insert into public.tasks (id, space_id, owner_id, title, builtin, anchor, effective_from) values
  ('94d00000-0000-4000-8000-0000000000c9', '94d00000-0000-4000-8000-0000000000a1', '94d00000-0000-4000-8000-0000000000e1',
   'Fajr', 'fajr', 'after_fajr', '2027-03-01');

create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.as_user(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.task(p_id text) returns text language sql security definer as $$
  select anchor::text || coalesce('@' || to_char(at_time, 'HH24:MI'), '') from public.tasks where id = p_id::uuid $$;
create function pg_temp.what(p_id text) returns text language sql security definer as $$
  select concat_ws('|', title, schedule, must, amount, effective_from, coalesce(effective_to::text, 'open')) from public.tasks where id = p_id::uuid $$;
create function pg_temp.ticks() returns text language sql security definer as $$
  select coalesce(string_agg(task_id::text || ':' || done, ',' order by task_id), 'none') from public.task_days
   where owner_id = '94d00000-0000-4000-8000-0000000000e1' $$;
create temp table snap (k text primary key, v text);
grant all on snap to authenticated;

-- 10 March, mid-morning in Lagos. She has ticked Istighfar.
select pg_temp.at('2027-03-10 09:00+00');
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id) values
  ('94d00000-0000-4000-8000-0000000000a1', '94d00000-0000-4000-8000-0000000000c2', '94d00000-0000-4000-8000-0000000000e1',
   '2027-03-10', true, '2027-03-10 08:30+00', gen_random_uuid());
select pg_temp.as_user('94d00000-0000-4000-8000-0000000000e1');
insert into snap values ('what', pg_temp.what('94d00000-0000-4000-8000-0000000000c1')), ('ticks', pg_temp.ticks()),
  ('day', (select jsonb_build_object('done', count(*) filter (where (t ->> 'done')::boolean), 'n', count(*))::text
             from jsonb_array_elements(public.my_day('94d00000-0000-4000-8000-0000000000a1') -> 'tasks') t));

-- She puts the gym after Asr.
select is(public.set_action_time('94d00000-0000-4000-8000-0000000000c1', 'after_asr'), 'after_asr', 'PLACE-ACTIONS: she sets her own action''s time');
select is(pg_temp.task('94d00000-0000-4000-8000-0000000000c1'), 'after_asr', 'PLACE-ACTIONS: today''s version now says after Asr');
select is((select t ->> 'anchor' from jsonb_array_elements(public.my_day('94d00000-0000-4000-8000-0000000000a1') -> 'tasks') t
            where t ->> 'title' = 'Gym workout'), 'after_asr', 'PLACE-ACTIONS: Today shows it from today, not tomorrow');
select is(pg_temp.task('94d00000-0000-4000-8000-0000000000c0'), 'any_time', 'PLACE-ACTIONS: a version that already ended is left as it was');
select is(pg_temp.what('94d00000-0000-4000-8000-0000000000c1'), (select v from snap where k = 'what'),
  'PLACE-ACTIONS: title, schedule, MUST, amount and dates are unchanged');
select is(pg_temp.ticks(), (select v from snap where k = 'ticks'), 'PLACE-ACTIONS: the day''s ticks are unchanged');
select is((select jsonb_build_object('done', count(*) filter (where (t ->> 'done')::boolean), 'n', count(*))::text
             from jsonb_array_elements(public.my_day('94d00000-0000-4000-8000-0000000000a1') -> 'tasks') t),
  (select v from snap where k = 'day'), 'PLACE-ACTIONS: the day''s score (done of total) is unchanged');

-- A clock time, then back to any time.
select is(public.set_action_time('94d00000-0000-4000-8000-0000000000c2', 'at_time', '05:45'), 'at_time', 'PLACE-ACTIONS: at a time she gives');
select is(pg_temp.task('94d00000-0000-4000-8000-0000000000c2'), 'at_time@05:45', 'PLACE-ACTIONS: with that time');
select throws_ok($$ select public.set_action_time('94d00000-0000-4000-8000-0000000000c2', 'at_time') $$, '22023', 'time needed',
  'PLACE-ACTIONS: "at a time" needs a time');
select is(public.set_action_time('94d00000-0000-4000-8000-0000000000c2', 'any_time', '07:00'), 'any_time', 'PLACE-ACTIONS: "Any time" stays a choice');
select is(pg_temp.task('94d00000-0000-4000-8000-0000000000c2'), 'any_time', 'PLACE-ACTIONS: and a stray time is dropped');

-- Not a built-in prayer, not an ended action, not someone else's.
select throws_ok($$ select public.set_action_time('94d00000-0000-4000-8000-0000000000c9', 'evening') $$, 'P0002', 'not found',
  'PLACE-ACTIONS: a built-in prayer keeps its prayer time');
select throws_ok($$ select public.set_action_time('94d00000-0000-4000-8000-0000000000c0', 'evening') $$, 'P0002', 'not found',
  'PLACE-ACTIONS: an action that already ended can''t be changed');
select pg_temp.as_user('94d00000-0000-4000-8000-0000000000e2');
select throws_ok($$ select public.set_action_time('94d00000-0000-4000-8000-0000000000c1', 'evening') $$, 'P0002', 'not found',
  'PLACE-ACTIONS: another member can''t change her action');
reset role;
select is(pg_temp.task('94d00000-0000-4000-8000-0000000000c1'), 'after_asr', 'PLACE-ACTIONS: so it is still after Asr');
select ok(not has_function_privilege('anon', 'public.set_action_time(uuid, public.time_anchor, time)', 'execute'),
  'PLACE-ACTIONS: signed-out visitors can''t call it');

select * from finish();
rollback;
