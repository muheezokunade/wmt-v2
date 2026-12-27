-- QURAN-PLAN (Focus part 3): a plan to finish the Qur'an. Made-up members in their own group, in UTC, from Thursday
-- 7 January 2027; Ramadan 1448 expected Monday 8 February to Monday 8 March (29 days). Rolls back.
-- The plan never writes a page: every check on the member's khatm place is that it moves only by their own reading.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(65);

create function pg_temp.u(p text) returns uuid language sql immutable as $$ select md5('quran-plan:' || p)::uuid $$;
create function pg_temp.act_as(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p timestamptz) returns void language sql as $$ select set_config('wmt.test_now', p::text, true) is null $$;
create function pg_temp.plan() returns jsonb language sql as $$ select public.my_quran_plan(pg_temp.u('a0')) $$;
create function pg_temp.place() returns int language sql as $$ select (public.my_quran_progress(pg_temp.u('a0')) ->> 'page')::int $$;
-- As the runner: every page she has, so a test can see the plan wrote none.
create function pg_temp.pages(p text) returns bigint language sql security definer as $$
  select coalesce(sum(pages), 0) from public.quran_reading_days where user_id = pg_temp.u(p) $$;
create function pg_temp.ticked(p_day date) returns boolean language sql security definer as $$
  select coalesce((select done from public.task_days where task_id = pg_temp.u('t1') and day = p_day), false) $$;
grant execute on all functions in schema pg_temp to authenticated;

insert into auth.users (id, email) values (pg_temp.u('e1'), 'qp-1@example.test'), (pg_temp.u('e2'), 'qp-2@example.test'), (pg_temp.u('e3'), 'qp-3@example.test');
insert into public.spaces (id, slug, name) values (pg_temp.u('a0'), 'quran-plan-test', 'Quran plan test');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone) values (pg_temp.u('a0'), 'UTC', false)
  on conflict (space_id) do update set default_time_zone = 'UTC', use_member_time_zone = false;
insert into public.memberships (space_id, user_id, created_at) values (pg_temp.u('a0'), pg_temp.u('e1'), '2026-12-01'), (pg_temp.u('a0'), pg_temp.u('e2'), '2026-12-01'), (pg_temp.u('a0'), pg_temp.u('e3'), '2026-12-01');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  (pg_temp.u('g1'), pg_temp.u('a0'), pg_temp.u('e1'), '2027-01-01', 'faith', 'Closer to the Qur''an', 600, 'pages'),
  (pg_temp.u('g3'), pg_temp.u('a0'), pg_temp.u('e3'), '2027-01-01', 'faith', 'Closer to the Qur''an', 600, 'pages');
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, effective_from) values
  (pg_temp.u('t1'), pg_temp.u('a0'), pg_temp.u('e1'), pg_temp.u('g1'), pg_temp.u('s1'), 'Read the Qur''an', '2027-01-01'),
  (pg_temp.u('t3'), pg_temp.u('a0'), pg_temp.u('e3'), pg_temp.u('g3'), pg_temp.u('s3'), 'Read the Qur''an', '2027-01-01');
-- 133 pages read in December: her khatm place is page 134, with 471 left.
insert into public.quran_reading_days (space_id, user_id, day, pages) values (pg_temp.u('a0'), pg_temp.u('e1'), '2026-12-20', 133), (pg_temp.u('a0'), pg_temp.u('e3'), '2026-12-20', 133);
create function pg_temp.ticked3(p_day date) returns boolean language sql security definer as $$
  select coalesce((select done from public.task_days where task_id = pg_temp.u('t3') and day = p_day), false) $$;
create function pg_temp.plan_row(p text) returns setof public.quran_readings language sql security definer as $$
  select * from public.quran_readings where owner_id = pg_temp.u(p) and kind = 'plan' and ended_at is null $$;
create function pg_temp.reset3() returns void language sql security definer as $$
  delete from public.excused_periods where user_id = pg_temp.u('e3');
  update public.quran_readings set ended_at = now() where owner_id = pg_temp.u('e3') and ended_at is null;
  delete from public.quran_reading_days where user_id = pg_temp.u('e3') and day > '2026-12-20';
  delete from public.task_days where task_id = pg_temp.u('t3') $$;
create function pg_temp.excuse3(p_from date, p_to date) returns void language sql security definer as $$
  insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.u('e3'), p_from, p_to) $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Thursday 7 January, before Ramadan -------------------------------------------------------------------------------
select pg_temp.at('2027-01-07T08:00:00Z');
select pg_temp.act_as('e1');
select is((select (j ->> 'page') || '|' || (j ->> 'left') || '|' || (j -> 'ramadan' ->> 'starts_on') || '|' || (j -> 'ramadan' ->> 'ends_on') || '|' || (j -> 'ramadan' ->> 'days')
             from (select pg_temp.plan() j) x), '134|471|2027-02-08|2027-03-08|29', 'QP-1: page 134, 471 left; Ramadan expected 8 February to 8 March, 29 days');
select throws_ok($$ select public.start_quran_plan(pg_temp.u('a0'), 'ramadan', null, false, false, pg_temp.u('nope')) $$, '42501', 'not_your_action', 'QP-2: only her own action');
select lives_ok($$ select public.start_quran_plan(pg_temp.u('a0'), 'ramadan', null, false, true, pg_temp.u('s1')) $$, 'QP-3: she starts This Ramadan, in five parts, ticking Read the Qur''an');
select is((select (j -> 'plan' ->> 'waiting') || '|' || (j -> 'plan' ->> 'first_day') || '|' || (j -> 'plan' ->> 'share') from (select pg_temp.plan() j) x),
  'true|2027-02-08|17', 'QP-4: it waits for 1 Ramadan: 17 pages a day');
select throws_ok($$ select public.start_quran_plan(pg_temp.u('a0'), 'days') $$, 'P0001', 'plan_running', 'QP-5: one plan at a time');

-- The moon moves 1 Ramadan, and a 30-day month.
reset role;
update private.ramadan_periods set starts_on = '2027-02-09', ends_on = '2027-03-09' where hijri_year = 1448;
select pg_temp.act_as('e1');
select is(pg_temp.plan() -> 'plan' ->> 'first_day', '2027-02-09', 'QP-6: 1 Ramadan a day later: the plan starts a day later');
reset role;
update private.ramadan_periods set starts_on = '2027-02-07', ends_on = '2027-03-07' where hijri_year = 1448;
select pg_temp.act_as('e1');
select is(pg_temp.plan() -> 'plan' ->> 'first_day', '2027-02-07', 'QP-7: a day earlier: it starts a day earlier');
reset role;
update private.ramadan_periods set starts_on = '2027-02-08', ends_on = '2027-03-09' where hijri_year = 1448;
select pg_temp.act_as('e1');
select is((select (j -> 'plan' ->> 'days') || '|' || (j -> 'plan' ->> 'share') from (select pg_temp.plan() j) x), '30|16', 'QP-8: a Ramadan of 30 days: 16 pages a day');
reset role;
update private.ramadan_periods set starts_on = '2027-02-08', ends_on = '2027-03-08' where hijri_year = 1448;
select pg_temp.act_as('e1');

-- Starting, changing and stopping write no page.
select is(pg_temp.pages('e1'), 133::bigint, 'QP-9: making the plan wrote no page');
select lives_ok($$ select public.stop_quran_plan(pg_temp.u('a0')) $$, 'QP-10: she stops it');
select is((select pg_temp.place() || '|' || pg_temp.pages('e1')), '134|133', 'QP-11: her place stays where it was');
select is(pg_temp.plan() -> 'plan', 'null'::jsonb, 'QP-12: and there is no plan');

-- In 30 days, from today.
select public.start_quran_plan(pg_temp.u('a0'), 'days', null, false, true, pg_temp.u('s1')) is not null;
select is((select (j -> 'plan' ->> 'first_day') || '|' || (j -> 'plan' ->> 'last_day') || '|' || (j -> 'plan' ->> 'day_no') || '|' || (j -> 'plan' ->> 'share') || '|' || (j -> 'plan' ->> 'from')
             from (select pg_temp.plan() j) x), '2027-01-07|2027-02-05|1|16|134', 'QP-13: in 30 days: Day 1, 16 pages from page 134');
select is((select string_agg(x ->> 'pages', ',' order by (x ->> 'n')::int) from jsonb_array_elements(pg_temp.plan() -> 'plan' -> 'parts') x), '4,3,3,3,3',
  'QP-14: in five parts after the prayers, the larger first');

-- She reads 5 pages in the Mushaf: her place moves by 5, and today's pages don't.
select public.complete_quran_reading(pg_temp.u('a0'), pg_temp.u('session-1'), '2027-01-07', 134, 0, 5);
select is((select pg_temp.place() || '|' || (j -> 'plan' ->> 'share') || '|' || (j -> 'plan' ->> 'read') || '|' || (j -> 'plan' ->> 'left') from (select pg_temp.plan() j) x),
  '139|16|5|466', 'QP-15: 5 read: page 139, 466 left, and today is still 16 pages');
select is((select (x ->> 'read') || ' of ' || (x ->> 'pages') from jsonb_array_elements(pg_temp.plan() -> 'plan' -> 'parts') x where x ->> 'n' = '2'), '1 of 3',
  'QP-16: the parts stay as set at the start of the day: the second says 1 of 3 read');
-- A double tap: the same session again changes nothing.
select public.complete_quran_reading(pg_temp.u('a0'), pg_temp.u('session-1'), '2027-01-07', 134, 0, 5);
select is(pg_temp.place(), 139, 'QP-17: a double tap: her place moves once');
-- A second phone, still showing page 134, can't move it again.
select throws_ok($$ select public.complete_quran_reading(pg_temp.u('a0'), pg_temp.u('session-2'), '2027-01-07', 134, 0, 5) $$, '22023', 'quran_progress_changed',
  'QP-18: a second phone from an old page is refused, as the reader already does');
select is(pg_temp.place(), 139, 'QP-19: and her place is still 139');
select ok(not pg_temp.ticked('2027-01-07'), 'QP-20: 5 of 16 read: nothing ticked yet');
-- Reading ahead: 20 more pages; the action ticks once.
select public.complete_quran_reading(pg_temp.u('a0'), pg_temp.u('session-3'), '2027-01-07', 139, 5, 20);
select is((select pg_temp.place() || '|' || (j -> 'plan' ->> 'read') || '|' || (j -> 'plan' ->> 'share') from (select pg_temp.plan() j) x), '159|16|16',
  'QP-21: reading ahead: page 159, and today''s 16 are read');
select ok(pg_temp.ticked('2027-01-07'), 'QP-22: today''s pages read tick Read the Qur''an');
select is((select count(*)::int from public.task_days where task_id = pg_temp.u('t1') and day = '2027-01-07' and done), 1, 'QP-23: once');

-- Friday: what was read ahead makes the days left lighter.
select pg_temp.at('2027-01-08T08:00:00Z');
select is((select (j -> 'plan' ->> 'day_no') || '|' || (j -> 'plan' ->> 'share') || '|' || (j -> 'plan' ->> 'from') from (select pg_temp.plan() j) x),
  '2|16|159', 'QP-24: Day 2 begins at page 159: 446 over 29 days, 16 a day');
-- Reading outside the plan ("Log pages read elsewhere") counts too.
select public.log_quran_pages(pg_temp.u('a0'), 3);
select is((select pg_temp.place() || '|' || (j -> 'plan' ->> 'read') from (select pg_temp.plan() j) x), '162|3', 'QP-25: 3 logged elsewhere: page 162, 3 of today''s read');
-- Reading the plan never moves her place.
select is((select pg_temp.place() || '|' || pg_temp.pages('e1') || '|' || pg_temp.place() from (select pg_temp.plan(), pg_temp.plan()) x), '162|161|162',
  'QP-26: opening the plan twice: her place doesn''t move (no page written)');

-- An excused day: In 30 days ends a day later; Ramadan and By a date keep their end.
reset role;
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.u('e1'), '2027-01-09', '2027-01-10');
select pg_temp.act_as('e1');
select is(pg_temp.plan() -> 'plan' ->> 'last_day', '2027-02-06', 'QP-27: an excused day ahead: In 30 days ends a day later straight away, so the days stay even');
select pg_temp.at('2027-01-11T08:00:00Z');
select is(pg_temp.plan() -> 'plan' ->> 'last_day', '2027-02-06', 'QP-28: and still once it has passed, not twice');
select lives_ok($$ select public.change_quran_plan_finish(pg_temp.u('a0'), '2027-01-31') $$, 'QP-29: she changes the finish day');
select is((select (j -> 'plan' ->> 'finish') || '|' || (j -> 'plan' ->> 'last_day') || '|' || (j -> 'plan' ->> 'share') || '|' || pg_temp.place() from (select pg_temp.plan() j) x),
  'date|2027-01-31|22|162', 'QP-30: by 31 January: 443 over 21 days, 22 a day, and her place unchanged');
reset role;
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.u('e1'), '2027-01-20', '2027-01-21');
select pg_temp.act_as('e1');
select is((select (j -> 'plan' ->> 'last_day') || '|' || (j -> 'plan' ->> 'share') from (select pg_temp.plan() j) x),
  '2027-01-31|23', 'QP-31: By a date keeps its end: the excused day ahead shares its pages over the days left (23 a day)');
select throws_ok($$ select public.change_quran_plan_finish(pg_temp.u('a0'), '2027-01-01') $$, '22023', 'invalid_date', 'QP-32: not a day already gone');

-- Finishing, and another khatm from page 1: the same day she finishes, the new plan starts where she is now.
reset role;
insert into public.quran_reading_days (space_id, user_id, day, pages) values (pg_temp.u('a0'), pg_temp.u('e1'), '2027-01-11', 443)
  on conflict (space_id, user_id, day) do update set pages = 443;  -- finished today: QP-34 starts another the same day
select pg_temp.act_as('e1');
select is((select (j -> 'plan' ->> 'finished') || '|' || pg_temp.place() from (select pg_temp.plan() j) x), 'true|1', 'QP-33: all 604 read: finished, and her place is page 1');
select public.stop_quran_plan(pg_temp.u('a0')) is not null;
select lives_ok($$ select public.start_quran_plan(pg_temp.u('a0'), 'days') $$, 'QP-34: she starts another khatm');
select is((select (j -> 'plan' ->> 'from_page') || '|' || (j -> 'plan' ->> 'left') || '|' || pg_temp.place() from (select pg_temp.plan() j) x), '1|604|1',
  'QP-35: from page 1, 604 left; her place didn''t jump');

-- After the lock: read, but not ticked.
select pg_temp.at('2027-01-12T23:30:00Z');
select public.stop_quran_plan(pg_temp.u('a0')) is not null;
select public.start_quran_plan(pg_temp.u('a0'), 'days', null, false, false, pg_temp.u('s1')) is not null;
select public.log_quran_pages(pg_temp.u('a0'), 30);
select ok(not pg_temp.ticked('2027-01-12'), 'QP-36: read after 11pm: nothing ticked');

-- Someone else.
select pg_temp.act_as('e2');
select is(pg_temp.plan() -> 'plan', 'null'::jsonb, 'QP-37: another member has no plan, and sees none of hers');
select is((select count(*)::int from public.quran_readings where kind = 'plan'), 0, 'QP-38: nor her plan''s row');
reset role;
select throws_ok($$ insert into public.quran_readings (space_id, owner_id, kind, from_ayah, to_ayah, starts_on, plan_from_page, plan_from_total, plan_finish, ends_on, moves_khatm)
  values (pg_temp.u('a0'), pg_temp.u('e2'), 'night', 1, 7, '2027-01-12', 1, 0, 'days', '2027-02-10', true) $$, '23514', null,
  'QP-39: only a plan moves the khatm place');

-- The Reviewer's seven cases (19:43), each from page 134 with 471 left, for a second member -------------------------
-- 1. In 30 days with excused days ahead stays even: the end moves by all of them at once.
select pg_temp.at('2027-01-07T08:00:00Z');
select pg_temp.act_as('e3');
select public.start_quran_plan(pg_temp.u('a0'), 'days', null, false, false, pg_temp.u('s3')) is not null;
select pg_temp.excuse3('2027-01-08', '2027-01-15');
select is((select (j -> 'plan' ->> 'share') || '|' || (j -> 'plan' ->> 'last_day') from (select pg_temp.plan() j) x), '16|2027-02-12',
  'QP-40: started 7 January, excused 8 to 14: still 16 a day, and the end moves by seven at once (excused days inside the plan)');
select pg_temp.reset3();
select public.start_quran_plan(pg_temp.u('a0'), 'days', null, false, false, pg_temp.u('s3')) is not null;
select pg_temp.excuse3('2027-02-03', '2027-02-10');
select is((select (j -> 'plan' ->> 'share') || '|' || (j -> 'plan' ->> 'last_day') from (select pg_temp.plan() j) x), '16|2027-02-12',
  'QP-41: excused days across the end (3 to 9 February): the end moves past them too, and the days stay even');
-- 6. An excused day itself has no pages; reading still counts.
select pg_temp.at('2027-02-04T08:00:00Z');
select is((select (j -> 'plan' ->> 'excused') || '|' || coalesce(j -> 'plan' ->> 'share', '-') || '|' || coalesce(jsonb_typeof(j -> 'plan' -> 'parts'), 'null')
             from (select pg_temp.plan() j) x), 'true|-|null', 'QP-42: an excused day waits quietly: no pages and no parts');
select public.log_quran_pages(pg_temp.u('a0'), 4);
select is((pg_temp.plan() -> 'plan' ->> 'read')::int, 4, 'QP-43: if they read anyway, it counts');
select ok(not pg_temp.ticked3('2027-02-04'), 'QP-44: and nothing is ticked on an excused day');
-- 2. After the finish day: over, no pages, no tick.
select pg_temp.at('2027-02-20T08:00:00Z');
select is((select (j -> 'plan' ->> 'over') || '|' || coalesce(j -> 'plan' ->> 'share', '-') from (select pg_temp.plan() j) x), 'true|-',
  'QP-45: after the finish day it''s over, with no pages for today');
select public.log_quran_pages(pg_temp.u('a0'), 10);
select ok(not pg_temp.ticked3('2027-02-20'), 'QP-46: and no tick');
-- …and "heavy" before that: a day's pages more than twice what was planned.
select pg_temp.reset3();
select pg_temp.at('2027-01-07T08:00:00Z');
select public.start_quran_plan(pg_temp.u('a0'), 'days', null, false, false, pg_temp.u('s3')) is not null;
select pg_temp.at('2027-01-30T08:00:00Z');
select is((select (j -> 'plan' ->> 'heavy') || '|' || (j -> 'plan' ->> 'share') || '|' || (j -> 'plan' ->> 'planned') from (select pg_temp.plan() j) x), 'true|68|16',
  'QP-47: nothing read for three weeks: 68 a day against 16 planned, so the screen can offer a later finish day');
-- 3. Finishing ends the plan by itself: tick that day only, and another starts without Stop.
select pg_temp.reset3();
select pg_temp.at('2027-01-07T08:00:00Z');
select public.start_quran_plan(pg_temp.u('a0'), 'days', null, false, false, pg_temp.u('s3')) is not null;
select public.log_quran_pages(pg_temp.u('a0'), 471);
select is((select (j -> 'plan' ->> 'finished') || '|' || (j -> 'plan' ->> 'finished_on') || '|' || pg_temp.ticked3('2027-01-07') from (select pg_temp.plan() j) x), 'true|2027-01-07|true',
  'QP-48: all 471 read on the 7th: finished, and ticked that day');
select pg_temp.at('2027-01-09T08:00:00Z');
select public.log_quran_pages(pg_temp.u('a0'), 1);
select ok(not pg_temp.ticked3('2027-01-09'), 'QP-49: a page two days later doesn''t tick "Read the Qur''an" for the finished plan');
select lives_ok($$ select public.start_quran_plan(pg_temp.u('a0'), 'days') $$, 'QP-50: another plan starts without Stop');
-- 4. Started during Ramadan: counted from the day it began.
select pg_temp.reset3();
select pg_temp.at('2027-02-18T08:00:00Z');
select public.start_quran_plan(pg_temp.u('a0'), 'ramadan') is not null;
select is((select (j -> 'plan' ->> 'day_no') || '|' || (j -> 'plan' ->> 'days') || '|' || (j -> 'plan' ->> 'share') || '|' || (j -> 'plan' ->> 'planned') from (select pg_temp.plan() j) x),
  '1|19|25|25', 'QP-51: begun on 18 February: Day 1 of 19, 25 a day, and nothing says "instead of 17"');
-- 5. The starting page changed by hand while a plan runs: left and pages from where the member is now.
select pg_temp.reset3();
select pg_temp.at('2027-01-07T08:00:00Z');
select public.start_quran_plan(pg_temp.u('a0'), 'days') is not null;
select public.save_quran_profile(pg_temp.u('a0'), 300, 60, '', 'ayat', 30);
select is((select (j -> 'plan' ->> 'left') || '|' || (j -> 'plan' ->> 'share') from (select pg_temp.plan() j) x),
  (604 - pg_temp.place() + 1) || '|' || ceil((604 - pg_temp.place() + 1) / 30.0)::int, 'QP-52: left and today''s pages both from the new place');
-- 7. A refused tick never loses pages.
select pg_temp.reset3();
reset role;
create function pg_temp.refuse() returns trigger language plpgsql as $$ begin raise exception 'refused for the test'; end $$;
create trigger refuse_ticks before insert or update on public.task_days for each row execute function pg_temp.refuse();
select pg_temp.act_as('e3');
select public.start_quran_plan(pg_temp.u('a0'), 'days', null, false, false, pg_temp.u('s3')) is not null;
select public.log_quran_pages(pg_temp.u('a0'), 20);
select is(pg_temp.pages('e3'), 153::bigint, 'QP-53: the tick was refused, and the 20 pages are still saved');
select public.log_quran_pages(pg_temp.u('a0'), 471);
select is((select r.plan_finished_on::text || '|' || pg_temp.pages('e3') from pg_temp.plan_row('e3') r), '2027-01-07|604',
  'QP-54: finishing with the tick refused: the pages stay, and the plan is still marked finished on the day it was');
reset role;
drop trigger refuse_ticks on public.task_days;

-- Reviewer, #830 27 Dec 00:42 ------------------------------------------------------------------------------------
select pg_temp.act_as('e3');
-- 1. "In 30 days" with excused days: planned over the 30 that count, and "Day n of 30".
select pg_temp.reset3();
select pg_temp.at('2027-01-07T08:00:00Z');
select pg_temp.excuse3('2027-01-15', '2027-01-19');
select public.start_quran_plan(pg_temp.u('a0'), 'days') is not null;
select is((select (j -> 'plan' ->> 'day_no') || '|' || (j -> 'plan' ->> 'days') || '|' || (j -> 'plan' ->> 'share') || '|' || (j -> 'plan' ->> 'planned') from (select pg_temp.plan() j) x),
  '1|30|' || ceil((605 - pg_temp.place()) / 30.0)::int || '|' || ceil((605 - pg_temp.place()) / 30.0)::int,
  'QP-55: 30 days with 4 excused ahead: Day 1 of 30, its pages a day as planned over the 30, and nothing says "instead of"');
select is((select j -> 'plan' ->> 'last_day' from (select pg_temp.plan() j) x), '2027-02-09', 'QP-56: the excused days move the end');
select pg_temp.at('2027-01-25T08:00:00Z');
select is((select (j -> 'plan' ->> 'day_no') || '|' || (j -> 'plan' ->> 'days') from (select pg_temp.plan() j) x),
  '15|30', 'QP-57: with the excused days behind: Day 15 of 30, counting only the days that count');
-- 2. Fewer than five pages after the prayers: only parts with pages, spread over the day.
select pg_temp.reset3();
select pg_temp.at('2027-01-07T08:00:00Z');
select public.start_quran_plan(pg_temp.u('a0'), 'date', '2028-12-06', false, true) is not null;
select is((select string_agg(x ->> 'prayer' || ':' || (x ->> 'from') || '-' || (x ->> 'to'), ',') from jsonb_array_elements(pg_temp.plan() -> 'plan' -> 'parts') x),
  'fajr:' || pg_temp.place() || '-' || pg_temp.place(), 'QP-58: one page a day: one part, after Fajr');
select pg_temp.reset3();
-- About 172 pages left (QP-52 moved the starting page): 120 days make 2 a day, 50 make 4.
select public.start_quran_plan(pg_temp.u('a0'), 'date', '2027-05-06', false, true) is not null;
select is((select string_agg(x ->> 'prayer' || ':' || (x ->> 'pages'), ',') from jsonb_array_elements(pg_temp.plan() -> 'plan' -> 'parts') x),
  'fajr:1,maghrib:1', 'QP-59: two pages: after Fajr and Maghrib, never a part with no pages');
select pg_temp.reset3();
select public.start_quran_plan(pg_temp.u('a0'), 'date', '2027-02-25', false, true) is not null;
select is((select string_agg(x ->> 'prayer', ',') from jsonb_array_elements(pg_temp.plan() -> 'plan' -> 'parts') x),
  'fajr,dhuhr,maghrib,isha', 'QP-60: four pages: after Fajr, Dhuhr, Maghrib and Isha');
-- 5. "Start today" on a waiting plan is one step, and a failure leaves the plan waiting.
select pg_temp.reset3();
select throws_ok($$ select public.start_quran_plan_today(pg_temp.u('a0')) $$, 'P0001', 'not_waiting', 'QP-61: only a waiting plan');
select public.start_quran_plan(pg_temp.u('a0'), 'ramadan', null, false, true, pg_temp.u('s3')) is not null;
reset role;
create function pg_temp.refuse_plan() returns trigger language plpgsql as $$ begin raise exception 'refused for the test'; end $$;
create trigger refuse_plans before insert on public.quran_readings for each row execute function pg_temp.refuse_plan();
select pg_temp.act_as('e3');
select throws_ok($$ select public.start_quran_plan_today(pg_temp.u('a0')) $$, null, null, 'QP-62a: the new plan refused');
select is((select (j -> 'plan' ->> 'waiting') from (select pg_temp.plan() j) x), 'true', 'QP-62: and the waiting plan is still there');
reset role;
drop trigger refuse_plans on public.quran_readings;
select pg_temp.act_as('e3');
select is((select (j -> 'plan' ->> 'waiting') || '|' || (j -> 'plan' ->> 'split') || '|' || (j -> 'plan' ->> 'action') || '|' || (j -> 'plan' ->> 'day_no')
             from (select public.start_quran_plan_today(pg_temp.u('a0')) j) x),
  'false|true|' || pg_temp.u('s3') || '|1', 'QP-63: it starts today, after the prayers and with its action, as chosen');
select is(pg_temp.plan() -> 'actions', jsonb_build_array(jsonb_build_object('series', pg_temp.u('s3'), 'title', 'Read the Qur''an')),
  'QP-64: their own Qur''an actions, to choose one to tick');
reset role;

select * from finish();
rollback;
