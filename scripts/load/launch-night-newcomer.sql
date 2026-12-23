-- LAUNCH-NIGHT-200: one newcomer on the night sign-ups open, as its own connection (psql -v n=… -v at=…). Each step is
-- one statement as the app sends it, timed; a refused step prints "ERROR" and the person carries on.
\set ON_ERROR_STOP off
\set QUIET on
select set_config('launch.uid', ('2b000000-0000-4000-8000-' || lpad(:'n', 12, '0'))::text, false) as u \gset
select set_config('launch.wmt', (select id::text from public.spaces where slug = 'wmt'), false) as w \gset
select set_config('wmt.test_now', :'at', false) as t \gset
select clock_timestamp() as t0 \gset
select true as step_place from (select public.register_website_season('2027', 'Member ' || :'n', 'launch-' || :'n' || '@example.test', '+2348012345678', array['Qur’an'])) x \gset
select round(extract(epoch from clock_timestamp() - :'t0'::timestamptz) * 1000) as ms \gset
\echo TIME place :ms
insert into auth.users (id, email) values (current_setting('launch.uid')::uuid, 'launch-' || :'n' || '@example.test');
select set_config('request.jwt.claims', json_build_object('sub', current_setting('launch.uid'), 'role', 'authenticated', 'aal', 'aal1')::text, false) as c \gset
set role authenticated;
select clock_timestamp() as t0 \gset
select public.join_open_season('2027') is not null as step_join \gset
select round(extract(epoch from clock_timestamp() - :'t0'::timestamptz) * 1000) as ms \gset
\echo TIME join :ms
select clock_timestamp() as t0 \gset
select (public.my_day(current_setting('launch.wmt')::uuid)) is not null as step_firstopen \gset
select round(extract(epoch from clock_timestamp() - :'t0'::timestamptz) * 1000) as ms \gset
\echo TIME my_day_first :ms
select clock_timestamp() as t0 \gset
select true as step_focus from (select public.save_onboarding(current_setting('launch.wmt')::uuid, 2, array['quran'], array[]::text[])) x \gset
select round(extract(epoch from clock_timestamp() - :'t0'::timestamptz) * 1000) as ms \gset
\echo TIME save_onboarding :ms
update public.profiles set first_name = 'Member', gender = case when :'n'::int % 2 = 0 then 'sister' else 'brother' end,
       adult_confirmed_at = now() where id = current_setting('launch.uid')::uuid;
select clock_timestamp() as t0 \gset
select public.save_goal(jsonb_build_object('id', '', 'space_id', current_setting('launch.wmt'), 'month', :'month', 'pillar', 'faith',
  'title', 'Read Qur''an every day', 'why', '', 'target_value', 30, 'target_unit', 'days',
  'actions', jsonb_build_array(jsonb_build_object('id', '', 'title', 'Read 2 pages of Qur''an', 'schedule', 'daily', 'days', null,
                                                  'anchor', 'after_fajr', 'at_time', '', 'must', false, 'amount', 1)))) is not null as step_starter \gset
select round(extract(epoch from clock_timestamp() - :'t0'::timestamptz) * 1000) as ms \gset
\echo TIME save_goal :ms
select true as step_5 from (select public.save_onboarding(current_setting('launch.wmt')::uuid, 5)) x \gset
select clock_timestamp() as t0 \gset
select public.accept_covenant(current_setting('launch.wmt')::uuid) is not null as step_covenant \gset
select round(extract(epoch from clock_timestamp() - :'t0'::timestamptz) * 1000) as ms \gset
\echo TIME accept_covenant :ms
select true as step_consent from (select public.give_family_consent(current_setting('launch.wmt')::uuid)) x \gset
select true as step_6 from (select public.save_onboarding(current_setting('launch.wmt')::uuid, 6)) x \gset
select clock_timestamp() as t0 \gset
select public.complete_onboarding(current_setting('launch.wmt')::uuid) is not null as step_done \gset
select round(extract(epoch from clock_timestamp() - :'t0'::timestamptz) * 1000) as ms \gset
\echo TIME complete_onboarding :ms
select clock_timestamp() as t0 \gset
select (public.my_day(current_setting('launch.wmt')::uuid)) is not null as step_today \gset
select round(extract(epoch from clock_timestamp() - :'t0'::timestamptz) * 1000) as ms \gset
\echo TIME my_day :ms
select clock_timestamp() as t0 \gset
select (public.my_tomorrow(current_setting('launch.wmt')::uuid)) is not null as step_tomorrow \gset
select round(extract(epoch from clock_timestamp() - :'t0'::timestamptz) * 1000) as ms \gset
\echo TIME my_tomorrow :ms
\echo RESULT place=:step_place join=:step_join focus=:step_focus starter=:step_starter covenant=:step_covenant consent=:step_consent done=:step_done today=:step_today tomorrow=:step_tomorrow
