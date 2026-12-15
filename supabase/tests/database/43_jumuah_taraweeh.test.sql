-- D-19 (Dec-43): on a Friday the built-in Dhuhr is "Jumu'ah or Dhuhr" for every member, the same
-- action and tick; in Ramadan, Taraweeh after Isha is a bonus on Today that never counts toward the
-- day and is never MUST. Ramadan 1448 is 8 Feb to 8 Mar 2027 (Aladhan), so Taraweeh nights are the
-- evenings of 7 Feb to 7 Mar; 8 Mar (the evening before Eid) has none.
-- A brother (u1) and a sister (u2) in Space S, which has built-in salah.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(20);

select set_config('wmt.test_now', '2027-02-01 08:00+00', true);
insert into auth.users (id, email) values
  ('d1900000-0000-4000-8000-0000000000e1', 'd19-u1@example.test'),
  ('d1900000-0000-4000-8000-0000000000e2', 'd19-u2@example.test');
update public.profiles set gender = 'sister', first_name = 'Amina' where id = 'd1900000-0000-4000-8000-0000000000e2';
insert into public.spaces (id, slug, name) values ('d1900000-0000-4000-8000-0000000000a1', 'd19-salah', 'Salah');
insert into public.space_settings (space_id, salah_built_in) values ('d1900000-0000-4000-8000-0000000000a1', true);
insert into public.memberships (space_id, user_id) values
  ('d1900000-0000-4000-8000-0000000000a1', 'd1900000-0000-4000-8000-0000000000e1'),
  ('d1900000-0000-4000-8000-0000000000a1', 'd1900000-0000-4000-8000-0000000000e2');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.title(p_user text, p_day date, p_builtin text) returns text language sql as $$
  select title from private.tasks_on('d1900000-0000-4000-8000-0000000000a1', p_user::uuid, p_day) where builtin = p_builtin
$$;
create function pg_temp.taraweeh(p_user text) returns uuid language sql as $$
  select id from public.tasks where owner_id = p_user::uuid and builtin = 'taraweeh'
$$;

select is((select count(*)::int from public.tasks where owner_id = 'd1900000-0000-4000-8000-0000000000e1' and builtin = 'taraweeh'), 1,
  'each member has Taraweeh, with nothing to set up');

-- Fridays ----------------------------------------------------------------------------------------------
-- Fri 5 Feb 2027 and Thu 4 Feb 2027.
select is(pg_temp.title('d1900000-0000-4000-8000-0000000000e1', '2027-02-05', 'dhuhr'), 'Jumu''ah or Dhuhr', 'Friday: Jumu''ah or Dhuhr');
select is(pg_temp.title('d1900000-0000-4000-8000-0000000000e2', '2027-02-05', 'dhuhr'), 'Jumu''ah or Dhuhr', 'for every member, sisters too');
select is(pg_temp.title('d1900000-0000-4000-8000-0000000000e1', '2027-02-04', 'dhuhr'), 'Dhuhr', 'an ordinary day: Dhuhr');
select is((select id from private.tasks_on('d1900000-0000-4000-8000-0000000000a1', 'd1900000-0000-4000-8000-0000000000e1', '2027-02-05') where builtin = 'dhuhr'),
          (select id from private.tasks_on('d1900000-0000-4000-8000-0000000000a1', 'd1900000-0000-4000-8000-0000000000e1', '2027-02-04') where builtin = 'dhuhr'),
  'the same action on both days, so streaks and history don''t split');
select results_eq(
  $$ select anchor, at_time from private.tasks_on('d1900000-0000-4000-8000-0000000000a1',
       'd1900000-0000-4000-8000-0000000000e1', '2027-02-05') where builtin = 'dhuhr' $$,
  $$ select anchor, at_time from private.tasks_on('d1900000-0000-4000-8000-0000000000a1',
       'd1900000-0000-4000-8000-0000000000e1', '2027-02-04') where builtin = 'dhuhr' $$,
  'Friday changes the label without moving the Dhuhr task time');
select is((select title from public.tasks where owner_id = 'd1900000-0000-4000-8000-0000000000e1' and builtin = 'dhuhr'), 'Dhuhr',
  'nothing stored changes');

select set_config('wmt.test_now', '2027-02-05 10:00+00', true);
select pg_temp.act_as('d1900000-0000-4000-8000-0000000000e1');
select is((select t ->> 'title' from jsonb_array_elements(public.my_day('d1900000-0000-4000-8000-0000000000a1') -> 'tasks') t where t ->> 'builtin' = 'dhuhr'),
  'Jumu''ah or Dhuhr', 'Today says it on a Friday');
select is((public.set_task_done((select id from public.tasks where owner_id = 'd1900000-0000-4000-8000-0000000000e1' and builtin = 'dhuhr'),
                                '2027-02-05', true, gen_random_uuid()) ->> 'pct')::int, 20, 'one tick, counted like Dhuhr (1 of 5)');
select is(jsonb_array_length(public.my_day('d1900000-0000-4000-8000-0000000000a1') -> 'bonus'), 0, 'no Taraweeh before Ramadan');
reset role;

-- A Ramadan night ---------------------------------------------------------------------------------------
select set_config('wmt.test_now', '2027-02-07 19:00+00', true);   -- 8pm in Lagos, the eve of 1 Ramadan
select pg_temp.act_as('d1900000-0000-4000-8000-0000000000e1');
select results_eq(
  $$ select t ->> 'title', (t ->> 'bonus')::boolean, (t ->> 'must')::boolean, (t ->> 'done')::boolean
       from jsonb_array_elements(public.my_day('d1900000-0000-4000-8000-0000000000a1') -> 'bonus') t $$,
  $$ values ('Taraweeh', true, false, false) $$, 'the first night of Ramadan: Taraweeh as a bonus');
select is((select count(*)::int from jsonb_array_elements(public.my_day('d1900000-0000-4000-8000-0000000000a1') -> 'tasks') t
            where t ->> 'builtin' = 'taraweeh'), 0, 'not among the day''s actions');
select is((public.set_task_done((select id from public.tasks where owner_id =
                'd1900000-0000-4000-8000-0000000000e1' and builtin = 'fajr'),
                '2027-02-07', true, gen_random_uuid()) ->> 'pct')::int, 20,
  'one required day task puts the Ramadan evening at 20 percent');
select results_eq(
  $$ select (result ->> 'total')::int, (result ->> 'done')::int, (result ->> 'pct')::int
       from public.set_task_done(pg_temp.taraweeh('d1900000-0000-4000-8000-0000000000e1'),
         '2027-02-07', true, gen_random_uuid()) result $$,
  $$ values (5, 1, 20) $$, 'the bonus tick changes neither total, done count, nor percent');
select results_eq(
  $$ select (result ->> 'total')::int, (result ->> 'done')::int, (result ->> 'pct')::int
       from public.set_task_done(pg_temp.taraweeh('d1900000-0000-4000-8000-0000000000e1'),
         '2027-02-07', false, gen_random_uuid()) result $$,
  $$ values (5, 1, 20) $$, 'undoing the bonus tick also leaves the day score unchanged');
select public.set_task_done(pg_temp.taraweeh('d1900000-0000-4000-8000-0000000000e1'), '2027-02-07', true, gen_random_uuid());
select is((select t ->> 'done' from jsonb_array_elements(public.my_day('d1900000-0000-4000-8000-0000000000a1') -> 'bonus') t), 'true',
  'Today shows it ticked');
reset role;
select is((select count(*)::int from private.tasks_on('d1900000-0000-4000-8000-0000000000a1', 'd1900000-0000-4000-8000-0000000000e1', '2027-02-07')), 5,
  'closing, streaks, the family and reminders still see the five only');

-- Never MUST, never counted ----------------------------------------------------------------------------
update public.tasks set must = true where owner_id = 'd1900000-0000-4000-8000-0000000000e1' and builtin is not null and effective_to is null;
select is((select must from public.tasks where id = pg_temp.taraweeh('d1900000-0000-4000-8000-0000000000e1')), false,
  'marking every prayer MUST (as MG-01 does for "all five") leaves Taraweeh optional');

-- The evening before Eid, and after Ramadan ------------------------------------------------------------
select set_config('wmt.test_now', '2027-03-08 19:00+00', true);
select pg_temp.act_as('d1900000-0000-4000-8000-0000000000e1');
select is(jsonb_array_length(public.my_day('d1900000-0000-4000-8000-0000000000a1') -> 'bonus'), 0, 'the evening before Eid has none');
select throws_ok(
  format($$ select public.set_task_done(%L, '2027-03-08', true, gen_random_uuid()) $$, pg_temp.taraweeh('d1900000-0000-4000-8000-0000000000e1')),
  'P0001', 'task_not_on_day', 'and it can''t be ticked off a Ramadan night');
reset role;

select * from finish();
rollback;
