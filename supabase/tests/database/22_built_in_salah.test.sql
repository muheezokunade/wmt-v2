-- D-14: built-in salah (Dec-36). A new member sees the five prayers on Today without setting
-- anything up, from the day after they join; ticking Asr updates the day; MUST is the member's
-- choice; they count only while the Space has them. Also: no reminders on a paused day.
-- u1 and u2 are in Space S before salah is switched on; u3 joins after; u4 is in Space T (off).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(16);

select set_config('wmt.test_now', '2027-03-10 08:00+00', true);   -- 9am in Lagos
insert into auth.users (id, email) values
  ('d1400000-0000-4000-8000-0000000000e1', 'd14-u1@example.test'),
  ('d1400000-0000-4000-8000-0000000000e2', 'd14-u2@example.test'),
  ('d1400000-0000-4000-8000-0000000000e3', 'd14-u3@example.test'),
  ('d1400000-0000-4000-8000-0000000000e4', 'd14-u4@example.test');
update public.profiles set gender = 'sister', first_name = 'Amina' where id = 'd1400000-0000-4000-8000-0000000000e1';
insert into public.spaces (id, slug, name) values
  ('d1400000-0000-4000-8000-0000000000a1', 'd14-salah', 'Salah'),
  ('d1400000-0000-4000-8000-0000000000a2', 'd14-other', 'Other');
insert into public.space_settings (space_id) values ('d1400000-0000-4000-8000-0000000000a1'), ('d1400000-0000-4000-8000-0000000000a2');
insert into public.memberships (space_id, user_id) values
  ('d1400000-0000-4000-8000-0000000000a1', 'd1400000-0000-4000-8000-0000000000e1'),
  ('d1400000-0000-4000-8000-0000000000a1', 'd1400000-0000-4000-8000-0000000000e2'),
  ('d1400000-0000-4000-8000-0000000000a2', 'd1400000-0000-4000-8000-0000000000e4');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.prayers(p_user text, p_day date) returns int language sql as $$
  select count(*)::int from private.tasks_on('d1400000-0000-4000-8000-0000000000a1', p_user::uuid, p_day) where builtin is not null
$$;

select is((select count(*)::int from public.tasks where owner_id = 'd1400000-0000-4000-8000-0000000000e1'), 0, 'off: no prayers yet');
update public.space_settings set salah_built_in = true where space_id = 'd1400000-0000-4000-8000-0000000000a1';
select results_eq(
  $$ select builtin, effective_from from public.tasks where owner_id = 'd1400000-0000-4000-8000-0000000000e1' order by effective_from, builtin $$,
  $$ values ('asr', '2027-03-11'::date), ('dhuhr', '2027-03-11'::date), ('fajr', '2027-03-11'::date), ('isha', '2027-03-11'::date), ('maghrib', '2027-03-11'::date),
            ('taraweeh', '2027-03-11'::date) $$,
  'switching it on gives every member the five (and Taraweeh for Ramadan, D-19), from tomorrow');
insert into public.memberships (space_id, user_id) values ('d1400000-0000-4000-8000-0000000000a1', 'd1400000-0000-4000-8000-0000000000e3');
select is((select count(*)::int from public.tasks where owner_id = 'd1400000-0000-4000-8000-0000000000e3' and builtin is not null), 6,
  'a member who joins later gets them too, with nothing to set up');
select is((select count(*)::int from public.tasks where owner_id = 'd1400000-0000-4000-8000-0000000000e4'), 0, 'not in a Space without them');
select is(pg_temp.prayers('d1400000-0000-4000-8000-0000000000e1', '2027-03-10'), 0, 'they start tomorrow (Dec-37)');

-- The next day on Today ---------------------------------------------------------------------------
select set_config('wmt.test_now', '2027-03-11 08:00+00', true);
select pg_temp.act_as('d1400000-0000-4000-8000-0000000000e1');
select results_eq(
  $$ select t ->> 'builtin', t ->> 'pillar', t ->> 'goal_id' from jsonb_array_elements(public.my_day('d1400000-0000-4000-8000-0000000000a1') -> 'tasks') t
      order by t ->> 'builtin' $$,
  $$ values ('asr', 'faith', null::text), ('dhuhr', 'faith', null), ('fajr', 'faith', null), ('isha', 'faith', null), ('maghrib', 'faith', null) $$,
  'Today shows the five, under Faith, with no goal');
select is((public.my_day('d1400000-0000-4000-8000-0000000000a1') ->> 'has_goals')::boolean, false, 'and they don''t count as a goal');
select is((public.set_task_done((select id from public.tasks where owner_id = 'd1400000-0000-4000-8000-0000000000e1' and builtin = 'asr'),
                                '2027-03-11', true, gen_random_uuid()) ->> 'pct')::int, 20, 'ticking Asr moves the day (1 of 5)');
select is((select count(*)::int from jsonb_array_elements(public.my_day('d1400000-0000-4000-8000-0000000000a1') -> 'tasks') t
            where (t ->> 'must')::boolean), 0, 'none is MUST unless she marks it');

-- MUST, from tomorrow ---------------------------------------------------------------------------------
select public.set_salah_must('d1400000-0000-4000-8000-0000000000a1', 'asr', true);
select public.set_salah_must('d1400000-0000-4000-8000-0000000000a1', 'asr', true);
reset role;
select results_eq(
  $$ select (select must from private.tasks_on('d1400000-0000-4000-8000-0000000000a1', 'd1400000-0000-4000-8000-0000000000e1', '2027-03-11') where builtin = 'asr'),
            (select must from private.tasks_on('d1400000-0000-4000-8000-0000000000a1', 'd1400000-0000-4000-8000-0000000000e1', '2027-03-12') where builtin = 'asr') $$,
  $$ values (false, true) $$, 'marking Asr MUST starts tomorrow');
select is((select count(*)::int from public.tasks where owner_id = 'd1400000-0000-4000-8000-0000000000e1' and builtin = 'asr'), 2,
  'saying it twice makes one change');
select is(pg_temp.prayers('d1400000-0000-4000-8000-0000000000e1', '2027-03-12'), 5, 'still five a day');
select pg_temp.act_as('d1400000-0000-4000-8000-0000000000e1');
select throws_ok($$ select public.set_salah_must('d1400000-0000-4000-8000-0000000000a1', 'witr', true) $$, 'P0001', 'not_found',
  'only the five');
reset role;

-- No reminders on a paused day (D-06) -------------------------------------------------------------------
insert into public.pauses (space_id, user_id, start_day, end_day) values
  ('d1400000-0000-4000-8000-0000000000a1', 'd1400000-0000-4000-8000-0000000000e2', '2027-03-11', '2027-03-17');
select set_config('wmt.test_now', '2027-03-11 05:00+00', true);   -- 6am in Lagos: the morning plan
select private.queue_due_notifications();
select results_eq(
  $$ select user_id::text from public.notifications
      where kind = 'morning' and user_id in ('d1400000-0000-4000-8000-0000000000e1', 'd1400000-0000-4000-8000-0000000000e2') $$,
  $$ values ('d1400000-0000-4000-8000-0000000000e1') $$, 'the morning plan goes to Amina, not to the member on a pause');

-- Off again ------------------------------------------------------------------------------------------------
update public.space_settings set salah_built_in = false where space_id = 'd1400000-0000-4000-8000-0000000000a1';
select is(pg_temp.prayers('d1400000-0000-4000-8000-0000000000e1', '2027-03-12'), 0, 'switched off, they no longer count');
select throws_ok($$ insert into public.tasks (space_id, owner_id, title, effective_from) values
  ('d1400000-0000-4000-8000-0000000000a1', 'd1400000-0000-4000-8000-0000000000e1', 'Loose', '2027-03-12') $$,
  '23514', null, 'an action needs a goal unless it''s a built-in prayer');

select * from finish();
rollback;
