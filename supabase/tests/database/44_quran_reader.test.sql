begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000007601', 'reader-user@example.test'),
  ('00000000-0000-0000-0000-000000007602', 'reader-other@example.test');
insert into public.spaces (id, slug, name) values ('00000000-0000-0000-0000-000000007603', 'reader-test', 'Reader test');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone) values ('00000000-0000-0000-0000-000000007603', 'UTC', false);
insert into public.memberships (space_id, user_id) values
  ('00000000-0000-0000-0000-000000007603', '00000000-0000-0000-0000-000000007601');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('00000000-0000-0000-0000-000000007604', '00000000-0000-0000-0000-000000007603',
   '00000000-0000-0000-0000-000000007601', '2026-12-01', 'faith', 'Read Qur’an', 20, 'pages');
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, effective_from) values
  ('00000000-0000-0000-0000-000000007605', '00000000-0000-0000-0000-000000007603',
   '00000000-0000-0000-0000-000000007601', '00000000-0000-0000-0000-000000007604',
   '00000000-0000-0000-0000-000000007606', 'Read a page', '2026-12-01');

select set_config('wmt.test_now', '2026-12-07T12:00:00Z', true);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000007601","role":"authenticated"}', true);
set local role authenticated;

select public.save_quran_profile('00000000-0000-0000-0000-000000007603', 602, 60, '', 'ayat', 30);
select public.save_quran_reader_preferences('00000000-0000-0000-0000-000000007603', 'verse', 'indopak', 5, 4, true, 7);
select is((select reader_preferences from public.quran_profiles),
  '{"mode":"verse","script":"indopak","arabic_size":5,"translation_size":4,"show_translation":true,"reciter":7}'::jsonb,
  'Reading mode, script, sizes, translation and reciter persist together');
select throws_ok($$select public.save_quran_reader_preferences('00000000-0000-0000-0000-000000007603',
  'verse', 'indopak', 6, 4, true, 7)$$, '22023', 'invalid_reader_preferences', 'Invalid font sizes are rejected');
select public.link_quran_reader_action('00000000-0000-0000-0000-000000007603', '00000000-0000-0000-0000-000000007606');
select is(public.my_quran_reader('00000000-0000-0000-0000-000000007603')->>'action',
  '00000000-0000-0000-0000-000000007606', 'The member can link a Faith action');
select public.log_quran_pages('00000000-0000-0000-0000-000000007603', 1);
select is_empty('select task_id from public.task_days', 'The manual log does not tick Today');

select public.complete_quran_reading('00000000-0000-0000-0000-000000007603',
  '00000000-0000-0000-0000-000000007607', '2026-12-07', 603, 1, 2);
select is((select pages from public.quran_reading_days), 3, 'The reader adds pages to the manual total');
select is((public.my_quran_reader('00000000-0000-0000-0000-000000007603')->'progress'->>'page')::integer,
  1, 'The khatm wraps to page one');
select is((select done from public.task_days where task_id = '00000000-0000-0000-0000-000000007605'),
  true, 'The linked Today action is ticked');

select public.complete_quran_reading('00000000-0000-0000-0000-000000007603',
  '00000000-0000-0000-0000-000000007607', '2026-12-07', 603, 1, 2);
select is((select pages from public.quran_reading_days), 3, 'A retried session is applied once');
select throws_ok($$select public.complete_quran_reading('00000000-0000-0000-0000-000000007603',
  '00000000-0000-0000-0000-000000007608', '2026-12-07', 603, 1, 1)$$,
  '22023', 'quran_progress_changed', 'An overlapping session cannot count the same pages twice');
select throws_ok($$select public.link_quran_reader_action('00000000-0000-0000-0000-000000007603',
  '00000000-0000-0000-0000-000000007608')$$, '22023', 'quran_action_unavailable', 'An arbitrary action cannot be linked');

select set_config('wmt.test_now', '2026-12-08T23:30:00Z', true);
select public.complete_quran_reading('00000000-0000-0000-0000-000000007603',
  '00000000-0000-0000-0000-000000007610', '2026-12-08', 1, 0, 1);
select is((select pages from public.quran_reading_days where day = '2026-12-08'), 1,
  'Reading after the day lock still saves personal progress');
select is_empty($$select task_id from public.task_days where day = '2026-12-08'$$,
  'Reading after the day lock cannot tick the linked action');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000007602","role":"authenticated"}', true);
select is_empty('select reader_preferences from public.quran_profiles', 'Reading settings are own-only');
select throws_ok($$select public.save_quran_reader_preferences('00000000-0000-0000-0000-000000007603',
  'verse', 'indopak', 1, 4, true, 7)$$, '42501', 'quran_not_available', 'A nonmember cannot set preferences in this Space');
select is_empty('select reader_sessions from public.quran_reading_days', 'Readers cannot see another member’s sessions');
select throws_ok($$select public.complete_quran_reading('00000000-0000-0000-0000-000000007603',
  '00000000-0000-0000-0000-000000007609', '2026-12-07', 1, 3, 1)$$,
  '42501', 'quran_not_available', 'Nonmembers cannot save reading in the Space');
select ok(not has_function_privilege('anon', 'public.complete_quran_reading(uuid,uuid,date,integer,integer,integer)', 'execute'),
  'Anonymous requests cannot execute the completion RPC');
select * from finish();
rollback;
