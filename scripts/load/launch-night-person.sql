-- LAUNCH-NIGHT: one newcomer, run as its own connection (psql -v n=1..80). Each step is one statement, as the app sends
-- it; a refused step is printed as "STEP <name> failed" and the person carries on, so every step is counted.
\set ON_ERROR_STOP off
\set QUIET on
select set_config('launch.uid', ('2b000000-0000-4000-8000-' || lpad(:'n', 12, '0'))::text, false) as u \gset
select set_config('launch.wmt', (select id::text from public.spaces where slug = 'wmt'), false) as w \gset
select set_config('wmt.test_now', '2026-12-30 19:35+00', false) as t \gset
-- The Worker saves her place (service role), then the email code makes her account.
select true as step_place from (select public.register_website_season('2027', 'Member ' || :'n', 'launch-' || :'n' || '@example.test', '+2348012345678', array['Qur’an'])) x \gset
insert into auth.users (id, email) values (current_setting('launch.uid')::uuid, 'launch-' || :'n' || '@example.test');
select set_config('request.jwt.claims', json_build_object('sub', current_setting('launch.uid'), 'role', 'authenticated', 'aal', 'aal1')::text, false) as c \gset
set role authenticated;
-- JOIN-DIRECT: "Open the app" joins her to the group whose season is open. No invite link.
select public.join_open_season('2027') is not null as step_join \gset
select true as step_focus from (select public.save_onboarding(current_setting('launch.wmt')::uuid, 2, array['quran'], array[]::text[])) x \gset
update public.profiles set first_name = 'Member', gender = case when :'n'::int % 2 = 0 then 'sister' else 'brother' end,
       adult_confirmed_at = now() where id = current_setting('launch.uid')::uuid;
select public.save_goal(jsonb_build_object('id', '', 'space_id', current_setting('launch.wmt'), 'month', '2026-12-01', 'pillar', 'faith',
  'title', 'Read Qur''an every day', 'why', '', 'target_value', 30, 'target_unit', 'days',
  'actions', jsonb_build_array(jsonb_build_object('id', '', 'title', 'Read 2 pages of Qur''an', 'schedule', 'daily', 'days', null,
                                                  'anchor', 'after_fajr', 'at_time', '', 'must', false, 'amount', 1)))) is not null as step_starter \gset
select true as step_5 from (select public.save_onboarding(current_setting('launch.wmt')::uuid, 5)) x \gset
select public.accept_covenant(current_setting('launch.wmt')::uuid) is not null as step_covenant \gset
select true as step_consent from (select public.give_family_consent(current_setting('launch.wmt')::uuid)) x \gset
select true as step_6 from (select public.save_onboarding(current_setting('launch.wmt')::uuid, 6)) x \gset
select public.complete_onboarding(current_setting('launch.wmt')::uuid) is not null as step_done \gset
select public.save_goal(jsonb_build_object('id', '', 'space_id', current_setting('launch.wmt'), 'month', '2027-01-01', 'pillar', 'health',
  'title', 'Walk every day', 'why', '', 'target_value', 30, 'target_unit', 'walks',
  'actions', jsonb_build_array(jsonb_build_object('id', '', 'title', 'Walk for 20 minutes', 'schedule', 'daily', 'days', null,
                                                  'anchor', 'after_asr', 'at_time', '', 'must', false, 'amount', 1)))) is not null as step_goal \gset
select (public.my_day(current_setting('launch.wmt')::uuid)) is not null as step_today \gset
-- 31 Dec: tick, close the day, see tomorrow.
select set_config('wmt.test_now', '2026-12-31 06:00+00', false) as t2 \gset
select public.set_task_done((select (t ->> 'id')::uuid from jsonb_array_elements(public.my_day(current_setting('launch.wmt')::uuid) -> 'tasks') t
                              where t ->> 'title' = 'Read 2 pages of Qur''an'), '2026-12-31', true, gen_random_uuid(), '2026-12-31 06:00+00') is not null as step_tick \gset
select set_config('wmt.test_now', '2026-12-31 20:00+00', false) as t3 \gset
select public.save_journal_entry(jsonb_build_object('space_id', current_setting('launch.wmt'), 'day', '2026-12-31', 'mood', 4,
  'gratitude', 'First day', 'share_with', '[]'::jsonb, 'client_id', gen_random_uuid())) is not null as step_close \gset
select exists (select 1 from jsonb_array_elements(public.my_tomorrow(current_setting('launch.wmt')::uuid) -> 'tasks') t
                where t ->> 'title' = 'Walk for 20 minutes') as step_tomorrow \gset
\echo RESULT place=:step_place join=:step_join focus=:step_focus starter=:step_starter covenant=:step_covenant consent=:step_consent done=:step_done goal=:step_goal today=:step_today tick=:step_tick close=:step_close tomorrow=:step_tomorrow
