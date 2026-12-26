-- QURAN-PLAN (Focus part 3): a plan to finish the Qur'an. Made-up people in their own group, in UTC, from Thursday
-- 7 January 2027; Ramadan 1448 expected Monday 8 February to Monday 8 March (29 days). Rolls back.
-- The plan never writes a page: every check on her khatm place is that it moves only by her own reading.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(39);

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

insert into auth.users (id, email) values (pg_temp.u('e1'), 'qp-1@example.test'), (pg_temp.u('e2'), 'qp-2@example.test');
insert into public.spaces (id, slug, name) values (pg_temp.u('a0'), 'quran-plan-test', 'Quran plan test');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone) values (pg_temp.u('a0'), 'UTC', false)
  on conflict (space_id) do update set default_time_zone = 'UTC', use_member_time_zone = false;
insert into public.memberships (space_id, user_id, created_at) values (pg_temp.u('a0'), pg_temp.u('e1'), '2026-12-01'), (pg_temp.u('a0'), pg_temp.u('e2'), '2026-12-01');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  (pg_temp.u('g1'), pg_temp.u('a0'), pg_temp.u('e1'), '2027-01-01', 'faith', 'Closer to the Qur''an', 600, 'pages');
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, effective_from) values
  (pg_temp.u('t1'), pg_temp.u('a0'), pg_temp.u('e1'), pg_temp.u('g1'), pg_temp.u('s1'), 'Read the Qur''an', '2027-01-01');
-- 133 pages read in December: her khatm place is page 134, with 471 left.
insert into public.quran_reading_days (space_id, user_id, day, pages) values (pg_temp.u('a0'), pg_temp.u('e1'), '2026-12-20', 133);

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
select is(pg_temp.plan() -> 'plan' ->> 'last_day', '2027-02-05', 'QP-27: an excused day ahead: the end doesn''t move yet');
select pg_temp.at('2027-01-11T08:00:00Z');
select is(pg_temp.plan() -> 'plan' ->> 'last_day', '2027-02-06', 'QP-28: once it has passed, In 30 days ends a day later');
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

select * from finish();
rollback;
