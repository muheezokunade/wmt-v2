-- TODAY-FAST (#27, 22 Dec): today_start answers in one read what Today used to ask for in many, with the same words
-- and under the same row-level security. Each part is compared with the read it stands in for. Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(27);

insert into auth.users (id, email) values
  ('0d1f0000-0000-4000-8000-0000000000e1', 'tfs-u1@example.test'),
  ('0d1f0000-0000-4000-8000-0000000000e2', 'tfs-u2@example.test'),
  ('0d1f0000-0000-4000-8000-0000000000e3', 'tfs-out@example.test');
update public.profiles set gender = 'sister', first_name = 'Amina', time_zone = 'UTC' where id = '0d1f0000-0000-4000-8000-0000000000e1';
update public.profiles set first_name = 'Bisi' where id = '0d1f0000-0000-4000-8000-0000000000e2';
insert into public.spaces (id, slug, name) values
  ('0d1f0000-0000-4000-8000-0000000000a1', 'tfs-one', 'First'),
  ('0d1f0000-0000-4000-8000-0000000000a2', 'tfs-two', 'Second'),
  ('0d1f0000-0000-4000-8000-0000000000a3', 'tfs-other', 'Not hers');
insert into public.space_settings (space_id, non_negotiable_miss_is_missed_day) values
  ('0d1f0000-0000-4000-8000-0000000000a1', false), ('0d1f0000-0000-4000-8000-0000000000a2', true);
insert into public.memberships (space_id, user_id, role, created_at) values
  ('0d1f0000-0000-4000-8000-0000000000a1', '0d1f0000-0000-4000-8000-0000000000e1', 'member', '2027-03-01 06:00+00'),
  ('0d1f0000-0000-4000-8000-0000000000a2', '0d1f0000-0000-4000-8000-0000000000e1', 'mentor', '2027-03-02 06:00+00'),
  ('0d1f0000-0000-4000-8000-0000000000a1', '0d1f0000-0000-4000-8000-0000000000e2', 'member', '2027-03-01 06:00+00'),
  ('0d1f0000-0000-4000-8000-0000000000a3', '0d1f0000-0000-4000-8000-0000000000e2', 'member', '2027-03-01 06:00+00');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('0d1f0000-0000-4000-8000-0000000000b1', '0d1f0000-0000-4000-8000-0000000000a1', '0d1f0000-0000-4000-8000-0000000000e1', '2027-03-01', 'faith', 'Salah', 150, 'prayers'),
  ('0d1f0000-0000-4000-8000-0000000000b2', '0d1f0000-0000-4000-8000-0000000000a1', '0d1f0000-0000-4000-8000-0000000000e2', '2027-03-01', 'faith', 'Hers', 150, 'prayers');
insert into public.tasks (id, space_id, owner_id, goal_id, title, target, effective_from) values
  ('0d1f0000-0000-4000-8000-0000000000c1', '0d1f0000-0000-4000-8000-0000000000a1', '0d1f0000-0000-4000-8000-0000000000e1', '0d1f0000-0000-4000-8000-0000000000b1', 'Read', '15-20 mins', '2027-03-01'),
  ('0d1f0000-0000-4000-8000-0000000000c2', '0d1f0000-0000-4000-8000-0000000000a1', '0d1f0000-0000-4000-8000-0000000000e1', '0d1f0000-0000-4000-8000-0000000000b1', 'Walk', null, '2027-03-01'),
  ('0d1f0000-0000-4000-8000-0000000000c3', '0d1f0000-0000-4000-8000-0000000000a1', '0d1f0000-0000-4000-8000-0000000000e2', '0d1f0000-0000-4000-8000-0000000000b2', 'Someone else''s', '5 pages', '2027-03-01');
insert into public.onboarding (space_id, user_id, step) values
  ('0d1f0000-0000-4000-8000-0000000000a1', '0d1f0000-0000-4000-8000-0000000000e1', 3),
  ('0d1f0000-0000-4000-8000-0000000000a1', '0d1f0000-0000-4000-8000-0000000000e2', 6);
insert into public.prayer_locations (user_id, lat, lng, label, tz) values
  ('0d1f0000-0000-4000-8000-0000000000e2', 6.52, 3.38, 'Near you', 'Africa/Lagos');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
select set_config('wmt.test_now', '2027-03-11 09:00+00', true);

-- Who may call it, and as whom it reads.
select ok(not has_function_privilege('anon', 'public.today_start(uuid, text)', 'execute'), 'signed-out callers can''t call it');
select ok(has_function_privilege('authenticated', 'public.today_start(uuid, text)', 'execute'), 'members can');
select ok(not (select prosecdef from pg_proc where oid = 'public.today_start(uuid, text)'::regprocedure),
  'it reads as the member, under her own row-level security');

select pg_temp.act_as('0d1f0000-0000-4000-8000-0000000000e1');
create temp table got on commit drop as select public.today_start() as j;

-- Her Spaces, and which one opens.
select is((select j -> 'spaces' from got),
  '[{"id":"0d1f0000-0000-4000-8000-0000000000a1","slug":"tfs-one","name":"First","role":"member","status":"active"},
    {"id":"0d1f0000-0000-4000-8000-0000000000a2","slug":"tfs-two","name":"Second","role":"mentor","status":"active"}]'::jsonb,
  'her own Spaces, in the order she joined, with her role in each');
select is((select j ->> 'space_id' from got), '0d1f0000-0000-4000-8000-0000000000a1', 'nothing remembered: her first Space');
select is(public.today_start('0d1f0000-0000-4000-8000-0000000000a2') ->> 'space_id', '0d1f0000-0000-4000-8000-0000000000a2', 'the one she used last');
select is(public.today_start('0d1f0000-0000-4000-8000-0000000000a3') ->> 'space_id', '0d1f0000-0000-4000-8000-0000000000a1', 'a Space she isn''t in: her first, never that one');
select is(public.today_start('0d1f0000-0000-4000-8000-0000000000a1', 'tfs-two') ->> 'space_id', '0d1f0000-0000-4000-8000-0000000000a2', 'on a Space''s address: that Space, whatever was used last');
select is(public.today_start(null, 'tfs-other') ->> 'space_id', null, 'on the address of a Space she isn''t in: none');
select ok(not public.today_start(null, 'tfs-other') ? 'day', 'and no day');

-- Each part says what the app's own read says.
select is((select j -> 'day' from got), public.my_day('0d1f0000-0000-4000-8000-0000000000a1'), 'her day, as my_day gives it');
select is((select j -> 'belt' from got), public.my_belt('0d1f0000-0000-4000-8000-0000000000a1'), 'her belt, as my_belt gives it');
select is((select j -> 'overdue' from got), '[]'::jsonb, 'nothing overdue: an empty list');
select is((select j -> 'targets' from got), '{"0d1f0000-0000-4000-8000-0000000000c1":"15-20 mins"}'::jsonb, 'the targets of today''s actions that have one');
select is((select j -> 'must_rule' from got), 'false'::jsonb, 'this Space turned the MUST rule off');
select is(public.today_start('0d1f0000-0000-4000-8000-0000000000a2') -> 'must_rule', 'true'::jsonb, 'the other kept it');
select is((select j #>> '{onboarding,step}' from got), '3', 'her welcome step, not anyone else''s');
select is(public.today_start('0d1f0000-0000-4000-8000-0000000000a2') -> 'onboarding', 'null'::jsonb, 'not started in the other Space: null');
select is((select j #>> '{profile,first_name}' from got), 'Amina', 'her own profile');
select is((select j -> 'location' from got), 'null'::jsonb, 'no saved location: null, not her family''s');
select is((select (j ->> 'unread')::bigint from got),
  (select count(*) from public.notifications where read_at is null and send_after <= now()), 'the bell''s count, as the app counts it');
reset role;

-- What blocks a tick comes with it.
insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, min_seconds) values
  ('0d1f0000-0000-4000-8000-0000000000a1', '0d1f0000-0000-4000-8000-0000000000e1', '0d1f0000-0000-4000-8000-0000000000e1', '2027-03-09', 'reflection_note', '2027-03-10 08:00+00', 60);
select pg_temp.act_as('0d1f0000-0000-4000-8000-0000000000e1');
select is(jsonb_array_length(public.today_start() -> 'overdue'), 1, 'an overdue item is in the answer');
select is(public.today_start() -> 'overdue',
  (select jsonb_agg(to_jsonb(i)) from public.my_overdue_items('0d1f0000-0000-4000-8000-0000000000a1') i), 'as my_overdue_items gives it');
reset role;

-- A paused Space (MT-05): the app shows its page; there is no day.
update public.spaces set status = 'suspended' where id = '0d1f0000-0000-4000-8000-0000000000a1';
select pg_temp.act_as('0d1f0000-0000-4000-8000-0000000000e1');
select is(public.today_start() #>> '{spaces,0,status}', 'suspended', 'a paused Space is still listed, as paused');
select ok(not public.today_start() ? 'day', 'and has no day to read');
reset role;

-- No Space at all, and nobody signed in.
select pg_temp.act_as('0d1f0000-0000-4000-8000-0000000000e3');
select is(public.today_start() -> 'spaces', '[]'::jsonb, 'no Space yet: an empty list, not an error');
reset role;
select set_config('request.jwt.claims', '', true);
set local role authenticated;
select throws_ok($$ select public.today_start() $$, '42501', 'not_signed_in', 'nobody signed in: refused');
reset role;

select * from finish();
rollback;
