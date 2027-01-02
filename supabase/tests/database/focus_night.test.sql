-- FOCUS-NIGHT (part 1 of Focus): tonight's recitation and Friday's Al-Kahf. Made-up people in their own group, on a
-- Thursday and the Friday after it, in UTC. Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(44);

create function pg_temp.u(p text) returns uuid language sql immutable as $$ select md5('focus-night:' || p)::uuid $$;
create function pg_temp.act_as(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
-- The reference is for functions only, so the ayah numbers the test needs are copied first, as the test runner.
create temp table ayah_n as select surah, ayah, n, page from private.quran_ayahs where surah in (2, 18, 32, 33, 67);
grant select on ayah_n to authenticated;
create function pg_temp.n(p_surah int, p_ayah int) returns int language sql as $$ select n from ayah_n where surah = p_surah and ayah = p_ayah $$;
create function pg_temp.night(p_pos int) returns uuid language sql as $$
  select id from public.quran_readings where owner_id = pg_temp.u('e1') and kind = 'night' and ended_at is null order by position offset p_pos - 1 limit 1 $$;
create function pg_temp.kahf() returns uuid language sql as $$
  select id from public.quran_readings where owner_id = pg_temp.u('e1') and kind = 'kahf' and ended_at is null $$;
create function pg_temp.ticked(p_task text, p_day date) returns boolean language sql as $$
  select coalesce((select done from public.task_days where task_id = pg_temp.u(p_task) and day = p_day), false) $$;

insert into auth.users (id, email) values (pg_temp.u('e1'), 'fn-1@example.test'), (pg_temp.u('e2'), 'fn-2@example.test'), (pg_temp.u('e3'), 'fn-3@example.test');
insert into public.spaces (id, slug, name) values (pg_temp.u('a0'), 'focus-night-test', 'Focus night test');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone) values (pg_temp.u('a0'), 'UTC', false);
insert into public.memberships (space_id, user_id) values (pg_temp.u('a0'), pg_temp.u('e1')), (pg_temp.u('a0'), pg_temp.u('e2'));
insert into public.memberships (space_id, user_id, created_at) values (pg_temp.u('a0'), pg_temp.u('e3'), '2026-12-01');
-- Open to these three only. Production's own setting is set aside for this test; e4 isn't on the list.
update private.focus_night_settings set everyone = false;
insert into private.focus_night_people (user_id) values (pg_temp.u('e1')), (pg_temp.u('e2')), (pg_temp.u('e3'));
insert into auth.users (id, email) values (pg_temp.u('e4'), 'fn-4@example.test');
insert into public.memberships (space_id, user_id) values (pg_temp.u('a0'), pg_temp.u('e4'));
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  (pg_temp.u('g1'), pg_temp.u('a0'), pg_temp.u('e1'), '2027-01-01', 'faith', 'Recite at night', 30, 'nights'),
  (pg_temp.u('g2'), pg_temp.u('a0'), pg_temp.u('e2'), '2027-01-01', 'faith', 'Someone else', 30, 'nights');
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, effective_from) values
  (pg_temp.u('t1'), pg_temp.u('a0'), pg_temp.u('e1'), pg_temp.u('g1'), pg_temp.u('s1'), 'Night recitation', '2027-01-01'),
  (pg_temp.u('t2'), pg_temp.u('a0'), pg_temp.u('e1'), pg_temp.u('g1'), pg_temp.u('s2'), 'Al-Kahf on Friday', '2027-01-01'),
  (pg_temp.u('t3'), pg_temp.u('a0'), pg_temp.u('e2'), pg_temp.u('g2'), pg_temp.u('s3'), 'Not hers', '2027-01-01');
-- c538 1: actions that tasks_on(Thursday) leaves out: Friday only, starting tomorrow; and one that ended.
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, schedule, days, effective_from, effective_to) values
  (pg_temp.u('t4'), pg_temp.u('a0'), pg_temp.u('e1'), pg_temp.u('g1'), pg_temp.u('s4'), 'Kahf on Fridays only', 'days', '{5}', '2027-01-01', null),
  (pg_temp.u('t5'), pg_temp.u('a0'), pg_temp.u('e1'), pg_temp.u('g1'), pg_temp.u('s5'), 'Starts tomorrow', 'daily', null, '2027-01-08', null),
  (pg_temp.u('t6'), pg_temp.u('a0'), pg_temp.u('e1'), pg_temp.u('g1'), pg_temp.u('s6'), 'Ended last week', 'daily', null, '2027-01-01', '2027-01-03');
-- c538 6: e3's December action, which the goals carry into January.
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  (pg_temp.u('g3'), pg_temp.u('a0'), pg_temp.u('e3'), '2026-12-01', 'faith', 'Recite at night', 30, 'nights');
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, effective_from) values
  (pg_temp.u('t9'), pg_temp.u('a0'), pg_temp.u('e3'), pg_temp.u('g3'), pg_temp.u('s9'), 'Night recitation', '2026-12-01');

-- Thursday 7 January 2027, 8pm.
select set_config('wmt.test_now', '2027-01-07T20:00:00Z', true);
select pg_temp.act_as('e1');
select throws_ok($$ select public.set_focus_night(pg_temp.u('a0'), true, true, pg_temp.u('s3'), null) $$, '42501', 'not_your_action',
  'FN-1: an action that isn''t hers can''t be linked');
select lives_ok($$ select public.set_focus_night(pg_temp.u('a0'), true, true, pg_temp.u('s1'), pg_temp.u('s2')) $$,
  'FN-2: she turns on tonight''s recitation and Friday''s Al-Kahf, each with its action');
create temp table tonight as select public.my_focus_night(pg_temp.u('a0')) as j;
select is((select string_agg((x ->> 'from') || '-' || (x ->> 'to'), ',') from tonight, jsonb_array_elements(j -> 'night') x),
  concat_ws(',', pg_temp.n(67, 1) || '-' || pg_temp.n(67, 30), pg_temp.n(32, 1) || '-' || pg_temp.n(32, 30), pg_temp.n(2, 285) || '-' || pg_temp.n(2, 286)),
  'FN-3: tonight is Al-Mulk, As-Sajdah, then the last two ayat of Al-Baqarah, as ayah numbers from the reference');
select is((select (j ->> 'friday') || '|' || (j -> 'kahf' ->> 'from') || '-' || (j -> 'kahf' ->> 'to') from tonight),
  'false|' || pg_temp.n(18, 1) || '-' || pg_temp.n(18, 110), 'FN-4: Al-Kahf is there, and today isn''t Friday');
select is((select (j -> 'night' -> 0 ->> 'pages')::int from tonight), 3, 'FN-5: Al-Mulk is three pages of the Mushaf (562 to 564)');
select is((select (j ->> 'night_action_title') || '|' || (j ->> 'kahf_action_title') from tonight), 'Night recitation|Al-Kahf on Friday',
  'FN-5b: each with its action''s name, for "Ticked on Today"');
select is((select string_agg(x ->> 'title', ',') from tonight, jsonb_array_elements(j -> 'actions') x), 'Al-Kahf on Friday,Kahf on Fridays only,Night recitation,Starts tomorrow',
  'FN-5c: her own actions to choose from, never another member''s: on a Thursday, a Friday-only one and one starting tomorrow too, not one that ended (c538)');
select lives_ok($$ select public.set_focus_night(pg_temp.u('a0'), true, true, pg_temp.u('s1'), pg_temp.u('s2')) $$, 'FN-6: turning it on again');
select is((select count(*) from public.quran_readings where owner_id = pg_temp.u('e1') and ended_at is null), 4::bigint, 'FN-7: makes no second list');

create temp table before as select public.my_quran_progress(pg_temp.u('a0')) as p;
select lives_ok($$ select public.mark_focus_reading(pg_temp.u('a0'), pg_temp.night(1), pg_temp.n(67, 30)) $$, 'FN-8: she finishes Al-Mulk');
select ok((select m.read_at = '2027-01-07T20:00:00Z' and m.upto_ayah = pg_temp.n(67, 30) from public.quran_reading_marks m where m.reading_id = pg_temp.night(1)),
  'FN-9: with the time she finished, for the timeline');
select is((select other_pages || '|' || pages from public.quran_reading_days where user_id = pg_temp.u('e1') and day = '2027-01-07'), '3|0',
  'FN-10: its three pages count apart from her khatm''s');
select is(public.my_quran_progress(pg_temp.u('a0')), (select p from before), 'FN-11: Al-Mulk doesn''t move her khatm place or her pages (c434)');
select lives_ok($$ select public.mark_focus_reading(pg_temp.u('a0'), pg_temp.night(1), pg_temp.n(67, 10)) $$, 'FN-12: an older mark from another phone');
select is((select upto_ayah from public.quran_reading_marks where reading_id = pg_temp.night(1)), pg_temp.n(67, 30)::smallint, 'FN-13: never goes backwards');
select throws_ok($$ select public.mark_focus_reading(pg_temp.u('a0'), pg_temp.kahf(), pg_temp.n(18, 5)) $$, '22023', 'not_today',
  'FN-14: Al-Kahf is read on Fridays');
select throws_ok($$ select public.mark_focus_reading(pg_temp.u('a0'), pg_temp.night(2), pg_temp.n(33, 1)) $$, '22023', 'invalid_ayah',
  'FN-15: only an ayah of that reading');

select public.mark_focus_reading(pg_temp.u('a0'), pg_temp.night(2), pg_temp.n(32, 12));
select is(public.my_focus_night(pg_temp.u('a0')) -> 'night' -> 1 ->> 'upto', pg_temp.n(32, 12)::text, 'FN-16: As-Sajdah to ayah 12: "Continue at ayah 13"');
select ok(not pg_temp.ticked('t1', '2027-01-07'), 'FN-17: nothing is ticked before the whole list is read');
select public.mark_focus_reading(pg_temp.u('a0'), pg_temp.night(2), pg_temp.n(32, 30));
select public.mark_focus_reading(pg_temp.u('a0'), pg_temp.night(3), pg_temp.n(2, 286));
select ok(pg_temp.ticked('t1', '2027-01-07') and not pg_temp.ticked('t2', '2027-01-07'), 'FN-18: the whole list read: Night recitation is ticked, and only it');
select is((select (j ->> 'night_ticked') || '|' || (j ->> 'kahf_ticked') from (select public.my_focus_night(pg_temp.u('a0')) j) x), 'true|false',
  'FN-18b: and the night says so, for "Ticked on Today"');
select is(public.my_quran_progress(pg_temp.u('a0')), (select p from before), 'FN-19: and her khatm place still hasn''t moved');

-- Someone else in the group.
select pg_temp.act_as('e2');
select throws_ok($$ select public.mark_focus_reading(pg_temp.u('a0'), pg_temp.night(2), pg_temp.n(32, 30)) $$, '42501', 'not_your_reading',
  'FN-20: another member can''t mark her reading');
select is((select count(*) from public.quran_readings) + (select count(*) from public.quran_reading_marks), 0::bigint,
  'FN-21: nor see her readings or marks');
reset role;
select throws_ok($$ update public.quran_readings set moves_khatm = true where kind = 'night' $$, '23514', null,
  'FN-22: a night reading can never move the khatm (only a plan may)');

-- Friday 8 January, 6am: Al-Kahf.
select set_config('wmt.test_now', '2027-01-08T06:00:00Z', true);
select pg_temp.act_as('e1');
select public.mark_focus_reading(pg_temp.u('a0'), pg_temp.kahf(), pg_temp.n(18, 45));
select public.mark_focus_reading(pg_temp.u('a0'), pg_temp.kahf(), pg_temp.n(18, 110));
select ok(pg_temp.ticked('t2', '2027-01-08') and not pg_temp.ticked('t1', '2027-01-08'), 'FN-23: Al-Kahf finished on Friday ticks its own action');
select is((select other_pages from public.quran_reading_days where user_id = pg_temp.u('e1') and day = '2027-01-08'),
  (select count(distinct page)::int from ayah_n where surah = 18), 'FN-24: each page of Al-Kahf counted once, apart from the khatm');
select is(public.my_focus_night(pg_temp.u('a0')) -> 'night' -> 0 ->> 'upto', null, 'FN-25: a new day, a new list: Thursday''s marks stay Thursday''s');
select ok(public.export_my_data() -> 'tables' ? 'quran_readings' or public.export_my_data()::text like '%quran_reading_marks%', 'FN-26: her readings are in her data download');
select public.set_focus_night(pg_temp.u('a0'), false, false);
select is(public.my_focus_night(pg_temp.u('a0')) -> 'night', '[]'::jsonb, 'FN-27: turned off, tonight''s list is gone (what she read stays)');

-- c538 1: Thursday 14 January. A Friday-only action linked on a Thursday stays linked, and is listed even once it ends.
select set_config('wmt.test_now', '2027-01-14T20:00:00Z', true);
select public.set_focus_night(pg_temp.u('a0'), true, true, pg_temp.u('s1'), pg_temp.u('s4')) is not null;
select public.set_focus_night(pg_temp.u('a0'), true, true, pg_temp.u('s1'), pg_temp.u('s4')) is not null;
select is(public.my_focus_night(pg_temp.u('a0')) ->> 'kahf_action', pg_temp.u('s4')::text, 'FN-28: saved again on a Thursday, the Friday-only link stays');
reset role;
update public.tasks set effective_to = '2027-01-13' where id = pg_temp.u('t4');
select pg_temp.act_as('e1');
select ok(exists (select 1 from jsonb_array_elements(public.my_focus_night(pg_temp.u('a0')) -> 'actions') x where x ->> 'series' = pg_temp.u('s4')::text),
  'FN-29: the linked action is always offered, even after it ended, so the select never falls back to None');

-- c538 2: when today closes, and after it has.
select is((select (j ->> 'closes_at') || '|' || (j ->> 'closed') from (select public.my_focus_night(pg_temp.u('a0')) j) x), '23:00|false',
  'FN-30: today closes at the group''s 11pm, and hasn''t yet');
select set_config('wmt.test_now', '2027-01-14T23:30:00Z', true);
select public.mark_focus_reading(pg_temp.u('a0'), pg_temp.night(1), pg_temp.n(67, 30)) is not null;
select public.mark_focus_reading(pg_temp.u('a0'), pg_temp.night(2), pg_temp.n(32, 30)) is not null;
select public.mark_focus_reading(pg_temp.u('a0'), pg_temp.night(3), pg_temp.n(2, 286)) is not null;
select is((select (j ->> 'closed') || '|' || (j ->> 'night_ticked') || '|' || (j -> 'night' -> 2 ->> 'read_at' is not null) from (select public.my_focus_night(pg_temp.u('a0')) j) x),
  'true|false|true', 'FN-31: read at 11:30pm: read, but not ticked, and the night says today has closed');
select ok(not pg_temp.ticked('t1', '2027-01-14'), 'FN-32: nothing ticked after the lock');

-- c538 6: a linked action still ticks on 1 January, after the goals carry into the new month.
reset role;
select set_config('wmt.test_now', '2026-12-31T20:00:00Z', true);
select pg_temp.act_as('e3');
select public.set_focus_night(pg_temp.u('a0'), true, false, pg_temp.u('s9'), null) is not null;
reset role;
select private.carry_month(pg_temp.u('a0'), pg_temp.u('e3'), '2026-12-31T20:30:00Z') is not null;
select ok(exists (select 1 from public.tasks t join public.goals g on g.id = t.goal_id
                   where t.owner_id = pg_temp.u('e3') and t.series_id = pg_temp.u('s9') and g.month = '2027-01-01'),
  'FN-33: the December action is carried into January, with its series');
select set_config('wmt.test_now', '2027-01-01T21:00:00Z', true);
select pg_temp.act_as('e3');
select public.mark_focus_reading(pg_temp.u('a0'), r.id, r.to_ayah) is not null
  from public.quran_readings r where r.owner_id = pg_temp.u('e3') and r.kind = 'night' and r.ended_at is null order by r.position;
reset role;
select ok(exists (select 1 from public.task_days d join public.tasks t on t.id = d.task_id join public.goals g on g.id = t.goal_id
                   where t.series_id = pg_temp.u('s9') and g.month = '2027-01-01' and d.day = '2027-01-01' and d.done),
  'FN-34: on 1 January the whole list read ticks January''s copy of the action');

-- A refused tick never loses the member's reading (Reviewer, 26 Dec 19:43 7).
create function pg_temp.refuse() returns trigger language plpgsql as $$ begin raise exception 'refused for the test'; end $$;
create trigger refuse_ticks before insert or update on public.task_days for each row execute function pg_temp.refuse();
select set_config('wmt.test_now', '2027-01-02T21:00:00Z', true);
select pg_temp.act_as('e3');
select public.mark_focus_reading(pg_temp.u('a0'), r.id, r.to_ayah) is not null
  from public.quran_readings r where r.owner_id = pg_temp.u('e3') and r.kind = 'night' and r.ended_at is null order by r.position;
reset role;
select is((select count(*)::int from public.quran_reading_marks m join public.quran_readings r on r.id = m.reading_id
            where r.owner_id = pg_temp.u('e3') and m.day = '2027-01-02' and m.read_at is not null), 3,
  'FN-35: the tick was refused, and all three marks are still saved');
drop trigger refuse_ticks on public.task_days;

-- Opened one person at a time.
reset role;
select pg_temp.act_as('e4');
select ok(public.my_focus_night(pg_temp.u('a0')) is null, 'somebody it is not open to gets nothing');
select throws_ok(format($$ select public.set_focus_night(%L, true, true) $$, pg_temp.u('a0')), '42501', 'quran_not_available', 'and cannot turn it on');
select throws_ok(format($$ select public.mark_focus_reading(%L, %L, 1) $$, pg_temp.u('a0'), pg_temp.u('x')), '42501', 'quran_not_available', 'nor mark a reading');
select throws_ok($$ select * from private.focus_night_people $$, '42501', null, 'nor see who has it');
reset role;
update private.focus_night_settings set everyone = true;
select pg_temp.act_as('e4');
select ok(public.my_focus_night(pg_temp.u('a0')) is not null, 'opened to everyone, they have it');
select lives_ok(format($$ select public.set_focus_night(%L, true, false) $$, pg_temp.u('a0')), 'and can turn it on');
reset role;
select * from finish();
rollback;
