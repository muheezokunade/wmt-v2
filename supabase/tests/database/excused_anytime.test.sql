-- 20270222970000 (EXCUSED-ANYTIME, Reviewer, #830 25 Dec): a sister switches "Skip on excused days" on one of her own
-- actions at any time, from her today. Days already closed never change, nothing moves, off wins from its day, the
-- month's window still has the last word from its copy's first day, and nobody but her can read the switch.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(31);

-- Her Lagos clock: Thursday 24 December 2026, mid-morning, inside her excused days (20 to 27 December).
select set_config('wmt.test_now', '2026-12-24 10:00+01', true);

insert into auth.users (id, email) values
  ('97e00000-0000-4000-8000-0000000000e1', 'excused-anytime-sister@example.test'),
  ('97e00000-0000-4000-8000-0000000000e2', 'excused-anytime-brother@example.test'),
  ('97e00000-0000-4000-8000-0000000000e3', 'excused-anytime-other@example.test');
update public.profiles set gender = 'sister', time_zone = 'Africa/Lagos' where id in ('97e00000-0000-4000-8000-0000000000e1', '97e00000-0000-4000-8000-0000000000e3');
update public.profiles set gender = 'brother', time_zone = 'Africa/Lagos' where id = '97e00000-0000-4000-8000-0000000000e2';
insert into public.spaces (id, slug, name) values ('97e00000-0000-4000-8000-0000000000a1', 'excused-anytime', 'EXCUSED-ANYTIME, disposable');
insert into public.memberships (space_id, user_id, created_at)
select '97e00000-0000-4000-8000-0000000000a1', id, '2026-11-20 08:00+00' from auth.users where email like 'excused-anytime-%';
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('97e00000-0000-4000-8000-0000000000b1', '97e00000-0000-4000-8000-0000000000a1', '97e00000-0000-4000-8000-0000000000e1', '2026-12-01', 'faith', 'Hers', 30, 'days'),
  ('97e00000-0000-4000-8000-0000000000b2', '97e00000-0000-4000-8000-0000000000a1', '97e00000-0000-4000-8000-0000000000e2', '2026-12-01', 'faith', 'His', 30, 'days'),
  ('97e00000-0000-4000-8000-0000000000b3', '97e00000-0000-4000-8000-0000000000a1', '97e00000-0000-4000-8000-0000000000e3', '2026-12-01', 'faith', 'Another sister''s', 30, 'days'),
  ('97e00000-0000-4000-8000-0000000000b4', '97e00000-0000-4000-8000-0000000000a1', '97e00000-0000-4000-8000-0000000000e1', '2027-01-01', 'faith', 'Hers, January', 30, 'days');
-- c1: hers, not marked. c2: hers, marked by the month. c3: his. c4: another sister's.
insert into public.tasks (id, series_id, space_id, owner_id, goal_id, title, schedule, anchor, excused, effective_from) values
  ('97e00000-0000-4000-8000-0000000000c1', '97e00000-0000-4000-8000-0000000000d1', '97e00000-0000-4000-8000-0000000000a1', '97e00000-0000-4000-8000-0000000000e1', '97e00000-0000-4000-8000-0000000000b1', 'Read from the Mushaf', 'daily', 'after_fajr', false, '2026-12-01'),
  ('97e00000-0000-4000-8000-0000000000c2', '97e00000-0000-4000-8000-0000000000d2', '97e00000-0000-4000-8000-0000000000a1', '97e00000-0000-4000-8000-0000000000e1', '97e00000-0000-4000-8000-0000000000b1', 'Duha', 'daily', 'any_time', true, '2026-12-01'),
  ('97e00000-0000-4000-8000-0000000000c3', '97e00000-0000-4000-8000-0000000000d3', '97e00000-0000-4000-8000-0000000000a1', '97e00000-0000-4000-8000-0000000000e2', '97e00000-0000-4000-8000-0000000000b2', 'Walk', 'daily', 'any_time', false, '2026-12-01'),
  ('97e00000-0000-4000-8000-0000000000c4', '97e00000-0000-4000-8000-0000000000d4', '97e00000-0000-4000-8000-0000000000a1', '97e00000-0000-4000-8000-0000000000e3', '97e00000-0000-4000-8000-0000000000b3', 'Hers too', 'daily', 'any_time', false, '2026-12-01'),
  ('97e00000-0000-4000-8000-0000000000c5', '97e00000-0000-4000-8000-0000000000d5', '97e00000-0000-4000-8000-0000000000a1', '97e00000-0000-4000-8000-0000000000e1', '97e00000-0000-4000-8000-0000000000b1', 'Salat al-Duha', 'daily', 'any_time', false, '2026-12-01');
insert into public.excused_periods (user_id, starts_on, ends_on) values ('97e00000-0000-4000-8000-0000000000e1', '2026-12-20', '2026-12-28');

create function pg_temp.act(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.aside(p_task text, p_day date) returns text language sql as $$
  select private.set_aside_reason(t.space_id, t.owner_id, t.series_id, t.excused, p_day) from public.tasks t where t.id = p_task::uuid
$$;
create function pg_temp.switches(p_series text) returns text language sql as $$
  select coalesce(string_agg(format('%s:%s-%s', case when is_on then 'on' else 'off' end, from_day, coalesce(to_day::text, '')), ', ' order by from_day), 'none')
    from private.excused_switches where series_id = p_series::uuid
$$;
create temp table got (id uuid);
grant all on got to authenticated;
create temp table exported (x jsonb);
grant all on exported to authenticated;

-- A tick she made earlier today, before switching.
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
values ('97e00000-0000-4000-8000-0000000000a1', '97e00000-0000-4000-8000-0000000000c1', '97e00000-0000-4000-8000-0000000000e1', '2026-12-24', true, '2026-12-24 07:30+01', gen_random_uuid());

-- 1. On, from today.
select pg_temp.act('97e00000-0000-4000-8000-0000000000e1');
select is(public.set_action_excused('97e00000-0000-4000-8000-0000000000c1', true), '2026-12-24'::date, 'EXC-ANY-1: she switches it on herself, with no admin, from today');
reset role;
select is(pg_temp.switches('97e00000-0000-4000-8000-0000000000d1'), 'on:2026-12-24-', 'EXC-ANY-2: one row, from her today, open');
select is(pg_temp.aside('97e00000-0000-4000-8000-0000000000c1', '2026-12-24'), 'excused', 'EXC-ANY-3: today it is set aside');
select is(pg_temp.aside('97e00000-0000-4000-8000-0000000000c1', '2026-12-23'), null, 'EXC-ANY-4: yesterday, a closed day, is as it was');
select ok(not exists (select 1 from private.tasks_on('97e00000-0000-4000-8000-0000000000a1', '97e00000-0000-4000-8000-0000000000e1', '2026-12-24') where id = '97e00000-0000-4000-8000-0000000000c1'),
  'EXC-ANY-5: today''s list leaves it out');
select ok(exists (select 1 from public.task_days where task_id = '97e00000-0000-4000-8000-0000000000c1' and day = '2026-12-24' and done),
  'EXC-ANY-6: the tick she made earlier today is still saved');
select is((select count(*)::int from public.tasks where series_id = '97e00000-0000-4000-8000-0000000000d1'), 1, 'EXC-ANY-7: no copy is made');

select pg_temp.act('97e00000-0000-4000-8000-0000000000e1');
insert into got select * from public.my_excused_actions();
reset role;
select ok(exists (select 1 from got where id = '97e00000-0000-4000-8000-0000000000c1'), 'EXC-ANY-8: her goal page shows it on');

-- 2. Off again the same day: the day's row goes, and the tick counts again.
select pg_temp.act('97e00000-0000-4000-8000-0000000000e1');
select is(public.set_action_excused('97e00000-0000-4000-8000-0000000000c1', false), '2026-12-24'::date, 'EXC-ANY-9: and off again');
reset role;
select is(pg_temp.switches('97e00000-0000-4000-8000-0000000000d1'), 'none', 'EXC-ANY-10: a row that started today goes');
select ok(exists (select 1 from private.tasks_on('97e00000-0000-4000-8000-0000000000a1', '97e00000-0000-4000-8000-0000000000e1', '2026-12-24') where id = '97e00000-0000-4000-8000-0000000000c1'),
  'EXC-ANY-11: it is on today''s list again, ticked');

-- 3. Off wins over the month's own mark, from its day only.
select pg_temp.act('97e00000-0000-4000-8000-0000000000e1');
select public.set_action_excused('97e00000-0000-4000-8000-0000000000c2', false);
reset role;
select is(pg_temp.aside('97e00000-0000-4000-8000-0000000000c2', '2026-12-24'), null, 'EXC-ANY-12: switched off, a marked action counts from today');
select is(pg_temp.aside('97e00000-0000-4000-8000-0000000000c2', '2026-12-23'), 'excused', 'EXC-ANY-13: and yesterday stays set aside');
delete from got;
select pg_temp.act('97e00000-0000-4000-8000-0000000000e1');
insert into got select * from public.my_excused_actions();
reset role;
select ok(not exists (select 1 from got where id = '97e00000-0000-4000-8000-0000000000c2'), 'EXC-ANY-14: her goal page shows it off');

-- 4. A change on a later day ends the earlier row yesterday; the earlier days keep it.
select pg_temp.act('97e00000-0000-4000-8000-0000000000e1');
select public.set_action_excused('97e00000-0000-4000-8000-0000000000c1', true);
reset role;
select set_config('wmt.test_now', '2026-12-26 10:00+01', true);
select pg_temp.act('97e00000-0000-4000-8000-0000000000e1');
select public.set_action_excused('97e00000-0000-4000-8000-0000000000c1', false);
reset role;
select is(pg_temp.switches('97e00000-0000-4000-8000-0000000000d1'), 'on:2026-12-24-2026-12-25', 'EXC-ANY-15: switched off on the 26th, the row ends on the 25th');
select is(pg_temp.aside('97e00000-0000-4000-8000-0000000000c1', '2026-12-25') || ',' || coalesce(pg_temp.aside('97e00000-0000-4000-8000-0000000000c1', '2026-12-26'), '-'),
  'excused,-', 'EXC-ANY-16: the 25th stays set aside; the 26th counts');

-- 5. The month's window still has the last word, from its copy's first day; a copy carries the switch on.
select pg_temp.act('97e00000-0000-4000-8000-0000000000e1');
select public.set_action_excused('97e00000-0000-4000-8000-0000000000c1', true);
reset role;
select is((private.task_copy((select t from public.tasks t where t.id = '97e00000-0000-4000-8000-0000000000c1'),
  '97e00000-0000-4000-8000-0000000000b1', '2027-01-01')).excused, true, 'EXC-ANY-17: next month''s copy starts with the switch as it stands');
update public.tasks set excused = false where id = '97e00000-0000-4000-8000-0000000000c1';  -- as save_goal writes it in the window, off (the value it had)
select is(pg_temp.switches('97e00000-0000-4000-8000-0000000000d1'), 'on:2026-12-24-2026-12-25', 'EXC-ANY-18: the window''s mark closes the switch from today');
select is(pg_temp.aside('97e00000-0000-4000-8000-0000000000c1', '2026-12-24'), 'excused', 'EXC-ANY-19: and leaves the days before as they were');

-- 5b. On, then next month's copy is made in the window without her touching the mark: on in the copy, and only there.
select pg_temp.act('97e00000-0000-4000-8000-0000000000e1');
select public.set_action_excused('97e00000-0000-4000-8000-0000000000c5', true);
reset role;
insert into public.tasks select (private.task_copy(t, '97e00000-0000-4000-8000-0000000000b4', '2027-01-01')).* from public.tasks t
 where t.id = '97e00000-0000-4000-8000-0000000000c5';
select is((select excused from public.tasks where series_id = '97e00000-0000-4000-8000-0000000000d5' and effective_from = '2027-01-01'), true,
  'EXC-ANY-25: next month''s copy, made without touching the mark, has it on');
select is(pg_temp.switches('97e00000-0000-4000-8000-0000000000d5'), 'on:2026-12-26-2026-12-31', 'EXC-ANY-26: and the switch stops where the copy starts, so it is said once');

-- 5c. After the 11pm lock her date is still the 26th, but the day has closed: the switch starts tomorrow, and the old row
--     ends today, as the close saw it.
select set_config('wmt.test_now', '2026-12-26 23:20+01', true);
select pg_temp.act('97e00000-0000-4000-8000-0000000000e1');
select is(public.set_action_excused('97e00000-0000-4000-8000-0000000000c2', true), '2026-12-27'::date, 'EXC-ANY-27: after the lock it counts from tomorrow');
reset role;
select is(coalesce(pg_temp.aside('97e00000-0000-4000-8000-0000000000c2', '2026-12-26'), '-') || ',' || pg_temp.aside('97e00000-0000-4000-8000-0000000000c2', '2026-12-27'),
  '-,excused', 'EXC-ANY-28: the closed 26th stays as it was counted (off); the 27th is set aside');

-- 5d. On its last day after the lock there is no day left: said as such, not as "changed".
update public.tasks set effective_to = '2026-12-26' where id = '97e00000-0000-4000-8000-0000000000c5';
select pg_temp.act('97e00000-0000-4000-8000-0000000000e1');
select throws_ok($$ select public.set_action_excused('97e00000-0000-4000-8000-0000000000c5', false) $$, 'P0001', 'excused_ends_today',
  'EXC-ANY-31: on its last day after the lock, it says the action ends today');
reset role;

-- 6. Only a sister, only her own, only signed in.
select pg_temp.act('97e00000-0000-4000-8000-0000000000e2');
select throws_ok($$ select public.set_action_excused('97e00000-0000-4000-8000-0000000000c3', true) $$, '22023', 'excused_not_sister', 'EXC-ANY-20: a brother can''t');
reset role;
select pg_temp.act('97e00000-0000-4000-8000-0000000000e1');
select throws_ok($$ select public.set_action_excused('97e00000-0000-4000-8000-0000000000c4', true) $$, 'P0002', null, 'EXC-ANY-21: nor anyone on another sister''s action');
reset role;

-- 7. Nobody but her can tell: the table and its reader are out of reach; only the switch itself is callable.
select ok(not has_table_privilege('authenticated', 'private.excused_switches', 'select'), 'EXC-ANY-22: members can''t read the switches');
select ok(not has_function_privilege('authenticated', 'private.excused_mark(uuid, boolean, date)', 'execute'), 'EXC-ANY-23: or ask for a mark');
select ok(not has_function_privilege('anon', 'public.set_action_excused(uuid, boolean)', 'execute'), 'EXC-ANY-24: someone signed out can''t switch');

-- 8. Hers to download, and gone with her account.
select pg_temp.act('97e00000-0000-4000-8000-0000000000e1');
insert into exported select public.export_my_data();
reset role;
select ok(jsonb_array_length((select x -> 'excused_switches' from exported)) > 0, 'EXC-ANY-29: her switches are in "Download my data"');
delete from auth.users where id = '97e00000-0000-4000-8000-0000000000e1';
select is((select count(*)::int from private.excused_switches where user_id = '97e00000-0000-4000-8000-0000000000e1'), 0,
  'EXC-ANY-30: deleting her account deletes them');

select * from finish();
rollback;
