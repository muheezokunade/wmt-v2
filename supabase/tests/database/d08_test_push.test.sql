-- D-08: "Send a test" in Settings. public.start_test_push(user, space) is for the notify Worker only
-- (service role): it records an urgent lock-reminder notification for that member and returns their
-- devices, so the Worker pushes it at once. Members can't call it; 3 tests an hour per member.
-- Synthetic accounts only; all rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(18);

select has_function('public', 'start_test_push', array['uuid', 'uuid'], 'start_test_push(user, space) exists');
select ok(not has_function_privilege('authenticated', 'public.start_test_push(uuid, uuid)', 'execute'), 'members cannot call it');
select ok(not has_function_privilege('anon', 'public.start_test_push(uuid, uuid)', 'execute'), 'signed-out callers cannot call it');
select ok(has_function_privilege('service_role', 'public.start_test_push(uuid, uuid)', 'execute'), 'the notify Worker can');

insert into auth.users (id, email) values
  ('a9300000-0000-4000-8000-000000000001', 'd08-amina@example.test'),
  ('a9300000-0000-4000-8000-000000000002', 'd08-nodevice@example.test'),
  ('a9300000-0000-4000-8000-000000000003', 'd08-outsider@example.test');
insert into public.memberships (space_id, user_id)
select s.id, u from public.spaces s,
       unnest(array['a9300000-0000-4000-8000-000000000001', 'a9300000-0000-4000-8000-000000000002']::uuid[]) u
 where s.slug = 'wmt';
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values
  ('a9300000-0000-4000-8000-000000000001', 'https://push.example.test/d08-android', 'k1', 'a1'),
  ('a9300000-0000-4000-8000-000000000001', 'https://push.example.test/d08-iphone', 'k2', 'a2');

create temp table t as select (select id from public.spaces where slug = 'wmt') as wmt;

-- SESS-01b: signing out stops pushes to that device only; signing out everywhere, to all of them. The app removes each
-- device as the member, before her sign-in ends.
savepoint signout;
create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_user, true);
  execute 'set local role authenticated';
end $$;
select pg_temp.act_as('a9300000-0000-4000-8000-000000000002');
select public.remove_push_subscription('https://push.example.test/d08-android');
select is((select count(*)::int from public.push_subscriptions), 0, 'SESS-01b: another member can''t see her devices');
select pg_temp.act_as('a9300000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.push_subscriptions), 2, 'nor remove one');
select public.remove_push_subscription('https://push.example.test/d08-android');
reset role;
select results_eq(
  $$ select public.start_test_push('a9300000-0000-4000-8000-000000000001', (select wmt from t)) -> 'devices' -> 0 ->> 'endpoint',
            (select count(*)::int from public.push_subscriptions where user_id = 'a9300000-0000-4000-8000-000000000001') $$,
  $$ values ('https://push.example.test/d08-iphone', 1) $$, 'the Android phone signs out: the iPhone still gets a test push, the Android doesn''t');
select pg_temp.act_as('a9300000-0000-4000-8000-000000000001');
select count(public.remove_push_subscription(endpoint)) from (select endpoint from public.push_subscriptions) mine;
reset role;
select is((select public.start_test_push('a9300000-0000-4000-8000-000000000001', (select wmt from t)) ->> 'error'), 'no_device', 'signed out everywhere: no device is left to push to');
rollback to savepoint signout;
savepoint deleted;
delete from auth.users where id = 'a9300000-0000-4000-8000-000000000001';
select is((select count(*)::int from public.push_subscriptions where endpoint like '%/d08-%'), 0, 'deleting the account removes its devices');
rollback to savepoint deleted;

-- A member with two devices: one lock-reminder test, urgent, ready to send, both devices returned.
create temp table r1 as select public.start_test_push('a9300000-0000-4000-8000-000000000001', (select wmt from t)) as j;
select is(jsonb_array_length((select j -> 'devices' from r1)), 2, 'both of the member''s devices are returned');
select results_eq(
  $$ select kind, title, urgent, push_status, url from public.notifications where id = ((select j ->> 'id' from r1))::uuid $$,
  $$ values ('system', 'One hour to the lock', true, 'sending', '/today') $$,
  'it is recorded as an urgent lock-reminder test, being sent now');
select is((select j ->> 'title' from r1), 'One hour to the lock', 'the Worker gets the lock reminder''s title');

-- No device: nothing is recorded.
select results_eq(
  $$ select j -> 'id', j -> 'devices', j ->> 'error'
       from (select public.start_test_push('a9300000-0000-4000-8000-000000000002', (select wmt from t)) j) x $$,
  $$ values ('null'::jsonb, '[]'::jsonb, 'no_device') $$,
  'a member with no device gets no_device');
select is((select count(*)::int from public.notifications where user_id = 'a9300000-0000-4000-8000-000000000002'), 0,
  'and nothing is recorded for them');

-- Notifications switched off for the member: refused, so a test never shows a phone working when reminders wouldn't.
savepoint s;
update public.profiles set push_enabled = false where id = 'a9300000-0000-4000-8000-000000000001';
select is((select public.start_test_push('a9300000-0000-4000-8000-000000000001', (select wmt from t)) ->> 'error'), 'push_off',
  'with notifications switched off, the test is refused (push_off)');
rollback to savepoint s;

-- Someone who isn't a member of the Space.
select throws_ok($$ select public.start_test_push('a9300000-0000-4000-8000-000000000003', (select wmt from t)) $$,
  '42501', 'not_a_member', 'someone outside the Space is refused');

-- Three tests an hour: the 4th is refused with PT429 (HTTP 429).
select lives_ok($$ select public.start_test_push('a9300000-0000-4000-8000-000000000001', (select wmt from t));
                   select public.start_test_push('a9300000-0000-4000-8000-000000000001', (select wmt from t)) $$,
  'a 2nd and 3rd test in the hour go through');
select throws_ok($$ select public.start_test_push('a9300000-0000-4000-8000-000000000001', (select wmt from t)) $$,
  'PT429', 'slow_down', 'the 4th test in an hour is refused');

select * from finish();
rollback;
