begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(16);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000001', 'learn@example.test'),
  ('00000000-0000-0000-0000-000000000002', 'other@example.test');
insert into public.spaces (id, slug, name)
values ('00000000-0000-0000-0000-000000000011', 'learn-space', 'Learn');
insert into public.space_settings (space_id, default_time_zone) values ('00000000-0000-0000-0000-000000000011', 'UTC');
insert into public.memberships (space_id, user_id) values
  ('00000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000002');

select set_config('wmt.test_now', '2026-12-07T08:00:00Z', true);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;

select throws_ok($$
  select public.create_learn_course('00000000-0000-0000-0000-000000000011',
    'Data skills', '', '2026-12-07', 2, array[1,1], 100, '21:00',
    '[{"title":"Start","study_on":"2026-12-07"}]'::jsonb)
$$, '22023', 'choose_matching_study_days', 'Weekly frequency requires exactly that many distinct study days');
select set_config('learn.test_course', public.create_learn_course('00000000-0000-0000-0000-000000000011',
    'Data skills', 'Example provider', '2026-12-07', 2, array[1,3], 100, '21:00',
    '[{"title":"Start","study_on":"2026-12-07"},{"title":"Next lesson","study_on":"2026-12-09"}]'::jsonb)::text, true);
select is(
  (select title from public.learn_lessons where completed_at is null order by position limit 1),
  'Start', 'Course starts with the first lesson as next up');
select is(
  (select count(*) from public.learn_plan(current_setting('learn.test_course')::uuid)),
  7::bigint, 'Commitments are dated through 21 days ahead inclusive');
select lives_ok($$ select public.set_learn_lesson(current_setting('learn.test_course')::uuid,
  (select id from public.learn_lessons where position = 1), true) $$, 'Member completes a lesson');
select is((select 100 * count(completed_at) / count(*) from public.learn_lessons),
  50::bigint, 'Completion data yields a 50% course ring');
select is(
  (select title from public.learn_lessons where completed_at is null order by position limit 1),
  'Next lesson', 'The next lesson advances when a lesson is completed');

select public.log_learn_study(current_setting('learn.test_course')::uuid, '2026-12-07', 79);
select is((select status from public.learn_plan(current_setting('learn.test_course')::uuid) where day = '2026-12-07'),
  'planned', '79% before the deadline still has time');
select set_config('wmt.test_now', '2026-12-07T22:00:00Z', true);
select is((select status from public.learn_plan(current_setting('learn.test_course')::uuid) where day = '2026-12-07'),
  'below_standard', '79% after the deadline is below standard');
select public.log_learn_study(current_setting('learn.test_course')::uuid, '2026-12-07', 80);
select is((select status from public.learn_plan(current_setting('learn.test_course')::uuid) where day = '2026-12-07'),
  'met', 'Exactly 80% meets the commitment');

select set_config('wmt.test_now', '2026-12-08T08:00:00Z', true);
select public.log_learn_study(current_setting('learn.test_course')::uuid, '2026-12-08', 40);
select is((select status from public.learn_plan(current_setting('learn.test_course')::uuid) where day = '2026-12-08'),
  'voluntary', 'Studying on a day off is voluntary');
select public.set_learn_schedule(current_setting('learn.test_course')::uuid, 2, array[2,4], 100, '21:00');
select is((select status from public.learn_plan(current_setting('learn.test_course')::uuid) where day = '2026-12-07'),
  'met', 'A schedule change preserves the previous day');
select public.add_learn_break(current_setting('learn.test_course')::uuid, '2026-12-10', '2026-12-10');
select is((select status from public.learn_plan(current_setting('learn.test_course')::uuid) where day = '2026-12-10'),
  'excused', 'A provider break excuses the commitment');

reset role;
insert into public.leave_days (space_id, user_id, day)
values ('00000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000001', '2026-12-15');
set local role authenticated;
select is((select status from public.learn_plan(current_setting('learn.test_course')::uuid) where day = '2026-12-15'),
  'excused', 'WMT leave excuses a course commitment');
select public.add_learn_milestone(current_setting('learn.test_course')::uuid, 'Submit project', '2026-12-09');
reset role;
select private.queue_learn_milestones();
select private.queue_learn_milestones();
select is((select count(*) from public.notifications where dedupe_key like 'learn-milestone:%'),
  1::bigint, 'Milestone produces one reminder even if the scheduler retries');
select ok(not exists (select 1 from public.day_results where space_id = '00000000-0000-0000-0000-000000000011')
  and not exists (select 1 from public.miss_items where space_id = '00000000-0000-0000-0000-000000000011'),
  'Course study does not write WMT scores or penalties');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.learn_plan(current_setting('learn.test_course')::uuid) $$,
  '42501', 'course_not_available', 'Another member in this Space cannot read the course plan');

select * from finish();
rollback;
