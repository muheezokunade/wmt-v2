-- LAUNCH-NIGHT (#27, Reviewer 22 Dec): one newcomer's first day on 30-31 December, end to end in the database, as the
-- app calls it. Sign-ups are closed, WMT's owner opens them, the newcomer saves a place, signs in (an email code makes
-- the account), opens the app and is joined (JOIN-DIRECT: no invite link), goes through Welcome, adds a goal for January,
-- ticks, closes the day and sees tomorrow. Synthetic accounts only; rolls back. The 80-people version is scripts/load/launch-night.sh.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(25);
-- The restore test runs this on a copy of a live group too: the names people there have are free for this test. Rolls back.
update public.profiles set first_name = null where first_name is not null;

-- WMT, as on production: a paid monthly plan with a 10-day trial, the 2027 season closed, one owner.
insert into public.spaces (slug, name) values ('wmt', 'We Move Tomorrow') on conflict (slug) do nothing;
insert into public.space_settings (space_id) select id from public.spaces where slug = 'wmt' on conflict do nothing;
update public.space_settings set open_seasons = array_remove(open_seasons, '2027');
update public.spaces set status = 'active', priced_at = coalesce(priced_at, '2026-12-01 00:00+00') where slug = 'wmt';
insert into public.member_plans (space_id, name, amount_kobo, trial_days)
select id, 'Monthly', 500000, 10 from public.spaces where slug = 'wmt'
 and not exists (select 1 from public.member_plans p where p.space_id = spaces.id and p.active);
-- A Space has one owner, and the copy of staging these also run on has its own already.
update public.memberships set role = 'admin' where role = 'owner' and space_id = (select id from public.spaces where slug = 'wmt');
insert into auth.users (id, email) values
  ('1a000000-0000-4000-8000-0000000000e1', 'launch-owner@example.test'),
  ('1a000000-0000-4000-8000-0000000000e2', 'launch-admin@example.test');
insert into public.memberships (space_id, user_id, role) values
  ((select id from public.spaces where slug = 'wmt'), '1a000000-0000-4000-8000-0000000000e1', 'owner'),
  ((select id from public.spaces where slug = 'wmt'), '1a000000-0000-4000-8000-0000000000e2', 'admin');
-- Read once, as the newcomer can't see the Space before she joins.
select set_config('launch.wmt', (select id::text from public.spaces where slug = 'wmt'), false);
create function pg_temp.wmt() returns uuid language sql stable as $$ select current_setting('launch.wmt')::uuid $$;
create function pg_temp.act_as(p_user text, p_aal text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
-- The Worker saves a place with the service role.
create function pg_temp.save_place(p_email text) returns void language sql security definer as $$
  select public.register_website_season('2027', 'Amina', p_email, '+2348012345678', array['Qur’an', 'Fitness']) $$;
create function pg_temp.goal(p_month text, p_title text, p_action text, p_anchor text) returns uuid language sql as $$
  select public.save_goal(jsonb_build_object(
    'id', '', 'space_id', pg_temp.wmt(), 'month', p_month, 'pillar', 'faith', 'title', p_title, 'why', '',
    'target_value', 30, 'target_unit', 'days',
    'actions', jsonb_build_array(jsonb_build_object('id', '', 'title', p_action, 'schedule', 'daily', 'days', null,
                                                    'anchor', p_anchor, 'at_time', '', 'must', false, 'amount', 1)))) $$;

-- 1. 30 Dec, 19:00 Lagos: sign-ups are closed.
select pg_temp.at('2026-12-30 18:00+00');
select is(public.season_open('2027'), false, '1. closed: the Join page is told so');
select throws_ok($$ select pg_temp.save_place('newcomer@example.test') $$, '22023', 'season_unavailable', '1. closed: a sign-up is refused');

-- 2. 20:30, the Goal-Setting Night: WMT's owner opens them (after the second sign-in step).
select pg_temp.act_as('1a000000-0000-4000-8000-0000000000e1', 'aal2');
select is(public.set_season_open('2027', true), true, '2. the owner opens sign-ups');
reset role;
select is(public.season_open('2027'), true, '2. the Join page is told at once');

-- 3. The newcomer saves a place, then signs in with an email code: the code makes her account.
select lives_ok($$ select pg_temp.save_place('newcomer@example.test') $$, '3. her place is saved');
insert into auth.users (id, email) values ('1a000000-0000-4000-8000-0000000000f1', 'newcomer@example.test');
select is((select count(*)::int from public.profiles where id = '1a000000-0000-4000-8000-0000000000f1'), 1, '3. signing in made her profile');

-- 4. She taps "Open the app": signed in, she is joined to the group whose season is open (JOIN-DIRECT). No invite link.
select pg_temp.at('2026-12-30 19:35+00');
select pg_temp.act_as('1a000000-0000-4000-8000-0000000000f1');
select is(public.join_open_season('2027'), pg_temp.wmt(), '4. opening the app puts her in WMT, with no invite link');
select is((select role::text from public.memberships where space_id = pg_temp.wmt() and user_id = '1a000000-0000-4000-8000-0000000000f1'), 'member', '4. as a member');

-- 5. Welcome, as the app does it: focus, about me, the starter plan (for tomorrow's month), the covenant, consent, done.
select lives_ok($$ select public.save_onboarding(pg_temp.wmt(), 2, array['quran', 'fitness'], array[]::text[]) $$, '5. focus saved');
select lives_ok($$ update public.profiles set first_name = 'Amina', gender = 'sister', adult_confirmed_at = now()
                    where id = '1a000000-0000-4000-8000-0000000000f1' $$, '5. about me saved');
select lives_ok($$ select pg_temp.goal('2026-12-01', 'Read Qur''an every day', 'Read 2 pages of Qur''an', 'after_fajr') $$, '5. the starter plan is saved');
select lives_ok($$ select public.save_onboarding(pg_temp.wmt(), 5) $$, '5. on to the covenant');
select lives_ok($$ select public.accept_covenant(pg_temp.wmt()) $$, '5. the covenant is accepted');
select lives_ok($$ select public.give_family_consent(pg_temp.wmt()) $$, '5. the family consent is given');
select lives_ok($$ select public.save_onboarding(pg_temp.wmt(), 6) $$, '5. the last step');
select isnt(public.complete_onboarding(pg_temp.wmt()), null, '5. Welcome is finished');

-- 6. At the Goal-Setting Night she adds her own goal for January.
select lives_ok($$ select pg_temp.goal('2027-01-01', 'Walk every day', 'Walk for 20 minutes', 'after_asr') $$, '6. her January goal is saved');
select lives_ok($$ select public.my_day(pg_temp.wmt()) $$, '6. Today opens on the night she joins');

-- 7. 31 Dec, 07:00 Lagos: her first day. She ticks her Qur'an reading.
select pg_temp.at('2026-12-31 06:00+00');
select is((select count(*)::int from jsonb_array_elements(public.my_day(pg_temp.wmt()) -> 'tasks') t where t ->> 'title' = 'Read 2 pages of Qur''an'),
          1, '7. her starter action is on Today on her first day');
select lives_ok($$ select public.set_task_done(
                     (select (t ->> 'id')::uuid from jsonb_array_elements(public.my_day(pg_temp.wmt()) -> 'tasks') t where t ->> 'title' = 'Read 2 pages of Qur''an'),
                     '2026-12-31', true, gen_random_uuid(), '2026-12-31 06:00+00') $$, '7. she ticks it');
select is((select (t ->> 'done')::boolean from jsonb_array_elements(public.my_day(pg_temp.wmt()) -> 'tasks') t where t ->> 'title' = 'Read 2 pages of Qur''an'),
          true, '7. and it stays ticked');

-- 8. 21:00 Lagos: she closes the day.
select pg_temp.at('2026-12-31 20:00+00');
select lives_ok($$ select public.save_journal_entry(jsonb_build_object('space_id', pg_temp.wmt(), 'day', '2026-12-31', 'mood', 4,
                     'gratitude', 'My first day', 'reflection', null, 'share_with', '[]'::jsonb, 'client_id', gen_random_uuid())) $$,
                  '8. she closes the day');

-- 9. She sees tomorrow: 1 January, with her January goal (the December starter plan has ended).
select is((public.my_tomorrow(pg_temp.wmt()) ->> 'day'), '2027-01-01', '9. tomorrow is 1 January');
select is((select count(*)::int from jsonb_array_elements(public.my_tomorrow(pg_temp.wmt()) -> 'tasks') t where t ->> 'title' = 'Walk for 20 minutes'),
          1, '9. her January action is in tomorrow''s plan');
select is((select count(*)::int from public.tomorrow_actions(pg_temp.wmt()) t where t.title = 'Walk for 20 minutes'),
          1, '9. and in "Tomorrow starts with" on Close your day');
reset role;

select * from finish();
rollback;
