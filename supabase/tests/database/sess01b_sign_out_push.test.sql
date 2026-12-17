-- SESS-01b (Muheez, 17 Dec, #27): signing out stops pushes to that device only; signing out everywhere, to all of the
-- member's devices. The app removes each device as the member, before her sign-in ends. Deleting the account removes
-- them too. Synthetic accounts only; all rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(5);

insert into auth.users (id, email) values
  ('a9310000-0000-4000-8000-000000000001', 'sess01b-amina@example.test'),
  ('a9310000-0000-4000-8000-000000000002', 'sess01b-nodevice@example.test'),
  ('a9310000-0000-4000-8000-000000000003', 'sess01b-outsider@example.test');
insert into public.memberships (space_id, user_id)
select s.id, u from public.spaces s,
       unnest(array['a9310000-0000-4000-8000-000000000001', 'a9310000-0000-4000-8000-000000000002']::uuid[]) u
 where s.slug = 'wmt';
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values
  ('a9310000-0000-4000-8000-000000000001', 'https://push.example.test/sess01b-android', 'k1', 'a1'),
  ('a9310000-0000-4000-8000-000000000001', 'https://push.example.test/sess01b-iphone', 'k2', 'a2');

create temp table t as select (select id from public.spaces where slug = 'wmt') as wmt;

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_user, true);
  execute 'set local role authenticated';
end $$;
select pg_temp.act_as('a9310000-0000-4000-8000-000000000002');
select public.remove_push_subscription('https://push.example.test/sess01b-android');
select is((select count(*)::int from public.push_subscriptions), 0, 'another member can''t see her devices');
select pg_temp.act_as('a9310000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.push_subscriptions), 2, 'nor remove one');
select public.remove_push_subscription('https://push.example.test/sess01b-android');
reset role;
select results_eq(
  $$ select public.start_test_push('a9310000-0000-4000-8000-000000000001', (select wmt from t)) -> 'devices' -> 0 ->> 'endpoint',
            (select count(*)::int from public.push_subscriptions where user_id = 'a9310000-0000-4000-8000-000000000001') $$,
  $$ values ('https://push.example.test/sess01b-iphone', 1) $$, 'the Android phone signs out: the iPhone still gets a test push, the Android doesn''t');
select pg_temp.act_as('a9310000-0000-4000-8000-000000000001');
select count(public.remove_push_subscription(endpoint)) from (select endpoint from public.push_subscriptions) mine;
reset role;
select is((select public.start_test_push('a9310000-0000-4000-8000-000000000001', (select wmt from t)) ->> 'error'), 'no_device', 'signed out everywhere: no device is left to push to');

insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values
  ('a9310000-0000-4000-8000-000000000001', 'https://push.example.test/sess01b-new', 'k3', 'a3');
delete from auth.users where id = 'a9310000-0000-4000-8000-000000000001';
select is((select count(*)::int from public.push_subscriptions where endpoint like '%/sess01b-%'), 0, 'deleting the account removes its devices');

select * from finish();
rollback;
