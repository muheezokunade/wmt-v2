-- D-16: my_tomorrow(), Today's preview for an empty day. A member who joins today has no actions
-- until tomorrow; Today shows tomorrow's: the five built-in prayers and her goal's action, with
-- its time, and a welcome while she has never had a day with actions. Outsiders can't read it.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(9);

select set_config('wmt.test_now', '2027-03-10 08:00+00', true);   -- 9am in Lagos
insert into auth.users (id, email) values
  ('d1600000-0000-4000-8000-0000000000e1', 'd16-u1@example.test'),
  ('d1600000-0000-4000-8000-0000000000e2', 'd16-u2@example.test');
insert into public.spaces (id, slug, name) values ('d1600000-0000-4000-8000-0000000000a1', 'd16-tomorrow', 'Tomorrow');
insert into public.space_settings (space_id, salah_built_in) values ('d1600000-0000-4000-8000-0000000000a1', true);
insert into public.memberships (space_id, user_id) values
  ('d1600000-0000-4000-8000-0000000000a1', 'd1600000-0000-4000-8000-0000000000e1');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('d1600000-0000-4000-8000-0000000000b1', 'd1600000-0000-4000-8000-0000000000a1', 'd1600000-0000-4000-8000-0000000000e1',
   '2027-03-01', 'health', 'Walk', 20, 'walks');
insert into public.tasks (id, space_id, owner_id, goal_id, title, must, effective_from, anchor, at_time) values
  ('d1600000-0000-4000-8000-0000000000c1', 'd1600000-0000-4000-8000-0000000000a1', 'd1600000-0000-4000-8000-0000000000e1',
   'd1600000-0000-4000-8000-0000000000b1', 'Walk 20 minutes', false, '2027-03-11', 'at_time', '06:30');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

select pg_temp.act_as('d1600000-0000-4000-8000-0000000000e1');
select is(jsonb_array_length(public.my_day('d1600000-0000-4000-8000-0000000000a1') -> 'tasks'), 0, 'her first day has no actions yet');
select is(public.my_tomorrow('d1600000-0000-4000-8000-0000000000a1') ->> 'day', '2027-03-11', 'tomorrow is the day after her open day');
select results_eq(
  $$ select coalesce(t ->> 'builtin', t ->> 'title'), t ->> 'at_time', t ->> 'pillar'
       from jsonb_array_elements(public.my_tomorrow('d1600000-0000-4000-8000-0000000000a1') -> 'tasks') t
      order by coalesce(t ->> 'builtin', t ->> 'title') collate "C" $$,
  $$ values ('Walk 20 minutes', '06:30', 'health'), ('asr', null, 'faith'), ('dhuhr', null, 'faith'), ('fajr', null, 'faith'),
            ('isha', null, 'faith'), ('maghrib', null, 'faith') $$,
  'with the five prayers and her goal''s action, at its time');
select is((public.my_tomorrow('d1600000-0000-4000-8000-0000000000a1') ->> 'first_day')::boolean, true, 'she gets a welcome');

-- An empty day closed as no_tasks still leaves her welcome; a counted day ends it.
reset role;
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct) values
  ('d1600000-0000-4000-8000-0000000000a1', 'd1600000-0000-4000-8000-0000000000e1', '2027-03-09', 'no_tasks', 0, 0, 0);
select pg_temp.act_as('d1600000-0000-4000-8000-0000000000e1');
select is((public.my_tomorrow('d1600000-0000-4000-8000-0000000000a1') ->> 'first_day')::boolean, true, 'an empty day doesn''t end the welcome');
reset role;
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct) values
  ('d1600000-0000-4000-8000-0000000000a1', 'd1600000-0000-4000-8000-0000000000e1', '2027-03-08', 'met', 5, 4, 80);
select pg_temp.act_as('d1600000-0000-4000-8000-0000000000e1');
select is((public.my_tomorrow('d1600000-0000-4000-8000-0000000000a1') ->> 'first_day')::boolean, false, 'a counted day does');

-- Just after midnight (the 23:00 lock has passed) her open day is the 11th, so tomorrow is the 12th.
select set_config('wmt.test_now', '2027-03-10 23:30+00', true);   -- 00:30 on the 11th in Lagos
select is(public.my_tomorrow('d1600000-0000-4000-8000-0000000000a1') ->> 'day', '2027-03-12', 'after midnight, tomorrow moves on');

-- Who may read -------------------------------------------------------------------------------------
select pg_temp.act_as('d1600000-0000-4000-8000-0000000000e2');
select throws_ok($$ select public.my_tomorrow('d1600000-0000-4000-8000-0000000000a1') $$, '42501', 'not_allowed',
  'someone outside the Space can''t read it');
reset role;
select set_config('request.jwt.claims', '', true);
select throws_ok($$ select public.my_tomorrow('d1600000-0000-4000-8000-0000000000a1') $$, '42501', 'not_signed_in',
  'nor can anyone signed out');

select * from finish();
rollback;
