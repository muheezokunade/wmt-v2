-- UNIQUE-NAMES (#27, Reviewer 23 Dec): the 29 December move never stops because of a name. Two moved members with
-- the same name as each other, and as someone who already took it in v2, all keep it. Made-up people only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(6);
-- The restore test runs this on a copy of a live group too: the names people there have are free for this test. Rolls back.
update public.profiles set first_name = null where first_name is not null;

select set_config('wmt.test_now', '2026-12-04 09:00+00', true);
insert into auth.users (id, email) values
  ('a9100000-0000-4000-8000-0000000000e1', 'un-move1@example.test'),
  ('a9100000-0000-4000-8000-0000000000e2', 'un-move2@example.test'),
  ('a9100000-0000-4000-8000-0000000000e3', 'un-new@example.test');
insert into public.profiles (id) select id from auth.users where email like 'un-%@example.test' on conflict (id) do nothing;

-- Someone new took "Halimah" in v2 before the move, through the app.
select set_config('request.jwt.claims', '{"sub":"a9100000-0000-4000-8000-0000000000e3","role":"authenticated"}', true);
set local role authenticated;
update public.profiles set first_name = 'Halimah' where id = 'a9100000-0000-4000-8000-0000000000e3';
reset role;
select set_config('request.jwt.claims', '', true);

-- The old app's export: two members called Halimah, one by her preferred name, one by her display name.
insert into migration.old_users (id, email, is_active, is_admin, created_at) values
  ('b9100000-0000-4000-8000-000000000001', 'un-move1@example.test', true, false, '2026-03-01'),
  ('b9100000-0000-4000-8000-000000000002', 'un-move2@example.test', true, false, '2026-03-01');
insert into migration.old_user_profiles (user_id, display_name, gender, timezone) values
  ('b9100000-0000-4000-8000-000000000002', 'HALIMAH  Yusuf', 'female', 'Africa/Lagos');
insert into migration.old_onboarding_profiles (user_id, preferred_name, gender) values
  ('b9100000-0000-4000-8000-000000000001', 'halimah', 'female');

select lives_ok($$ select migration.run('un-move1@example.test') $$, 'moving a member whose name is taken does not stop');
select lives_ok($$ select migration.run('un-move2@example.test') $$, 'nor does moving a second member with the same name');
select is((select first_name from public.profiles where id = 'a9100000-0000-4000-8000-0000000000e1'), 'halimah', 'the first keeps her name');
select is((select first_name from public.profiles where id = 'a9100000-0000-4000-8000-0000000000e2'), 'HALIMAH', 'and so does the second');
select is((select user_id from private.profile_names where key = 'halimah'), 'a9100000-0000-4000-8000-0000000000e3'::uuid,
  'the name stays with the member who took it first');

-- A moved member who then changes her name in the app must choose a free one.
select set_config('request.jwt.claims', '{"sub":"a9100000-0000-4000-8000-0000000000e1","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$ update public.profiles set first_name = 'Halimah Adeyemi' where id = 'a9100000-0000-4000-8000-0000000000e1' $$,
  'and she can change it to a free one later');
reset role;

select * from finish();
rollback;
