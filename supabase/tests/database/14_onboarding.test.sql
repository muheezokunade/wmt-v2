-- D-11: the first 10 days. Done when: a test member finishes the flow; covenant and consent rows
-- exist; their tasks start tomorrow. u1 joins Space O (owner o); x is in no Space. Own rows only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(16);
-- The restore test runs this on a copy of a live group too: the names people there have are free for this test. Rolls back.
update public.profiles set first_name = null where first_name is not null;

insert into auth.users (id, email) values
  ('d1100000-0000-4000-8000-0000000000e0', 'd11-owner@example.test'),
  ('d1100000-0000-4000-8000-0000000000e1', 'd11-u1@example.test'),
  ('d1100000-0000-4000-8000-0000000000e2', 'd11-u2@example.test'),
  ('d1100000-0000-4000-8000-0000000000ef', 'd11-x@example.test');
insert into public.spaces (id, slug, name) values ('d1100000-0000-4000-8000-0000000000a1', 'd11-onb', 'Onboarding');
insert into public.space_settings (space_id) values ('d1100000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id, role) values
  ('d1100000-0000-4000-8000-0000000000a1', 'd1100000-0000-4000-8000-0000000000e0', 'owner'),
  ('d1100000-0000-4000-8000-0000000000a1', 'd1100000-0000-4000-8000-0000000000e1', 'member'),
  ('d1100000-0000-4000-8000-0000000000a1', 'd1100000-0000-4000-8000-0000000000e2', 'member');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;

select pg_temp.at('2027-03-10 10:00+00');
select pg_temp.act_as('d1100000-0000-4000-8000-0000000000e1');

-- Steps 1 to 3: answers are kept, "save and finish later" -------------------------------------
select lives_ok($$ select public.save_onboarding('d1100000-0000-4000-8000-0000000000a1', 2, array['salah', 'quran'], null) $$,
  'step 2: what she wants to make progress on is saved');
select public.save_onboarding('d1100000-0000-4000-8000-0000000000a1', 3, null, array['fade_day_4']);
select results_eq(
  $$ select step::int, focus, blockers from public.onboarding where user_id = 'd1100000-0000-4000-8000-0000000000e1' $$,
  $$ values (3, array['salah', 'quran'], array['fade_day_4']) $$, 'answers and the step she reached are kept');
select public.save_onboarding('d1100000-0000-4000-8000-0000000000a1', 1, null, null);
select is((select step::int from public.onboarding where user_id = 'd1100000-0000-4000-8000-0000000000e1'), 3,
  'going back a step doesn''t lose her place');

-- Finishing needs everything ------------------------------------------------------------------
select throws_ok($$ select public.complete_onboarding('d1100000-0000-4000-8000-0000000000a1') $$, 'P0001', 'name_needed', 'a first name');
update public.profiles set first_name = 'Amina' where id = 'd1100000-0000-4000-8000-0000000000e1';
select throws_ok($$ select public.complete_onboarding('d1100000-0000-4000-8000-0000000000a1') $$, 'P0001', 'gender_needed', 'Brother or Sister');
update public.profiles set gender = 'sister' where id = 'd1100000-0000-4000-8000-0000000000e1';
select throws_ok($$ update public.profiles set gender = 'brother' where id = 'd1100000-0000-4000-8000-0000000000e1' $$,
  '42501', 'gender_set_by_admin', 'Brother/Sister is set once; after that only an admin changes it (DEC-33)');
select throws_ok($$ select public.complete_onboarding('d1100000-0000-4000-8000-0000000000a1') $$, 'P0001', 'adult_needed', '18 or over (DEC-26)');
update public.profiles set adult_confirmed_at = now() where id = 'd1100000-0000-4000-8000-0000000000e1';
select throws_ok($$ select public.complete_onboarding('d1100000-0000-4000-8000-0000000000a1') $$, 'P0001', 'covenant_needed', 'the covenant');
select ok(public.accept_covenant('d1100000-0000-4000-8000-0000000000a1') is not null, 'she accepts the covenant');
select throws_ok($$ select public.complete_onboarding('d1100000-0000-4000-8000-0000000000a1') $$, 'P0001', 'consent_needed',
  'and the separate family consent (DEC-15)');
select lives_ok($$ select public.give_family_consent() $$, 'she agrees that her family sees her goals and days');
select ok(public.complete_onboarding('d1100000-0000-4000-8000-0000000000a1') is not null, 'then she has finished');

-- Done when: the rows exist, and her tasks start tomorrow ---------------------------------------
select results_eq(
  $$ select version from public.covenant_acceptances where user_id = 'd1100000-0000-4000-8000-0000000000e1' $$,
  $$ values ('2026-12') $$, 'the covenant acceptance is stored with its version (and date)');
select ok((select family_visibility_at is not null from public.profiles where id = 'd1100000-0000-4000-8000-0000000000e1'),
  'the consent is stored');
select public.save_goal(jsonb_build_object('space_id', 'd1100000-0000-4000-8000-0000000000a1', 'month', '2027-03-01',
  'pillar', 'faith', 'title', 'Pray all five on time', 'target_value', 150, 'target_unit', 'prayers',
  'actions', jsonb_build_array(jsonb_build_object('title', 'Pray all five on time', 'schedule', 'daily', 'anchor', 'any_time', 'must', true))));
select is((select min(effective_from) from public.tasks where owner_id = 'd1100000-0000-4000-8000-0000000000e1'),
  '2027-03-11'::date, 'her starter plan''s actions start tomorrow');

-- Who sees what -----------------------------------------------------------------------------------
select pg_temp.act_as('d1100000-0000-4000-8000-0000000000ef');
select throws_ok($$ select public.save_onboarding('d1100000-0000-4000-8000-0000000000a1', 2, null, null) $$,
  '42501', 'not_allowed', 'someone outside the Space can''t onboard into it');

select * from finish();
rollback;
