-- INVITE-1 (Reviewer's plan, #27, 19 Dec): Invite a friend. Her code, who invited whom at a first join, 50 coins
-- once when the friend's first membership payment succeeds, taken back on a full refund with what's already
-- spent forgiven (choice (a)). Synthetic data only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(32);

insert into auth.users (id, email) values
  ('9a1f0000-0000-4000-8000-0000000000a1', 'inv1-a@example.test'),
  ('9a1f0000-0000-4000-8000-0000000000b1', 'inv1-b@example.test'),
  ('9a1f0000-0000-4000-8000-0000000000c1', 'inv1-c@example.test'),
  ('9a1f0000-0000-4000-8000-0000000000d1', 'inv1-d@example.test'),
  ('9a1f0000-0000-4000-8000-0000000000e1', 'inv1-e@example.test'),
  ('9a1f0000-0000-4000-8000-0000000000f1', 'inv1-f@example.test'),
  ('9a1f0000-0000-4000-8000-000000000011', 'inv1-g@example.test'),
  ('9a1f0000-0000-4000-8000-000000000012', 'inv1-h@example.test'),
  ('9a1f0000-0000-4000-8000-0000000000aa', 'inv1-owner@example.test');
update public.profiles set time_zone = 'UTC', first_name = 'Friend ' || substr(id::text, 35, 2) where id::text like '9a1f0000-%';
update public.profiles set first_name = 'Bisi' where id = '9a1f0000-0000-4000-8000-0000000000b1';

insert into public.spaces (id, slug, name) values
  ('9a1f0000-0000-4000-8000-000000000001', 'invite-1-on', 'INVITE-1, disposable'),
  ('9a1f0000-0000-4000-8000-000000000002', 'invite-1-off', 'INVITE-1 off, disposable');
insert into public.space_settings (space_id, friend_invites) values
  ('9a1f0000-0000-4000-8000-000000000001', true), ('9a1f0000-0000-4000-8000-000000000002', false);
insert into public.member_plans (id, space_id, name, amount_kobo, trial_days)
values ('9a1f0000-0000-4000-8000-000000000003', '9a1f0000-0000-4000-8000-000000000001', 'Monthly', 500000, 10);
insert into public.memberships (space_id, user_id, role) values
  ('9a1f0000-0000-4000-8000-000000000001', '9a1f0000-0000-4000-8000-0000000000aa', 'owner'),
  ('9a1f0000-0000-4000-8000-000000000001', '9a1f0000-0000-4000-8000-0000000000a1', 'member'),
  ('9a1f0000-0000-4000-8000-000000000001', '9a1f0000-0000-4000-8000-0000000000e1', 'member'),
  ('9a1f0000-0000-4000-8000-000000000002', '9a1f0000-0000-4000-8000-0000000000a1', 'member');
insert into public.invites (space_id, code, role) values
  ('9a1f0000-0000-4000-8000-000000000001', 'inv1-join', 'member'),
  ('9a1f0000-0000-4000-8000-000000000002', 'inv1-join-off', 'member');
-- D was moved from the old app.
insert into migration.id_map (old_table, old_id, new_id) values ('users', 'inv1-old-d', '9a1f0000-0000-4000-8000-0000000000d1');

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.pay(p_ref text, p_user uuid) returns text language plpgsql as $$
begin
  insert into public.payments (space_id, user_id, reference, amount_kobo, kind, plan_id)
  values ('9a1f0000-0000-4000-8000-000000000001', p_user, p_ref, 500000, 'membership', '9a1f0000-0000-4000-8000-000000000003');
  return public.apply_payment_success(p_ref, jsonb_build_object('status', 'success', 'amount', 500000, 'currency', 'NGN',
    'id', (extract(epoch from clock_timestamp()) * 1000000)::bigint % 1000000000, 'paid_at', now()::text, 'channel', 'card'));
end $$;
create function pg_temp.coins(p_user uuid, p_friend uuid) returns integer language sql as $$
  select coalesce(sum(amount), 0)::int from public.coin_ledger
   where space_id = '9a1f0000-0000-4000-8000-000000000001' and user_id = p_user
     and (key = 'invite:' || p_friend or key like 'invite:' || p_friend || ':c%') $$;
create function pg_temp.balance(p_user uuid) returns integer language sql as $$
  select coalesce(sum(amount), 0)::int from public.coin_ledger
   where space_id = '9a1f0000-0000-4000-8000-000000000001' and user_id = p_user $$;
create temp table inv1_t (k text primary key, v text);
grant all on inv1_t to authenticated;

-- 1. Her code ----------------------------------------------------------------------------------------------------------
select pg_temp.act_as('9a1f0000-0000-4000-8000-0000000000a1');
insert into inv1_t values ('a', public.my_friend_link('9a1f0000-0000-4000-8000-000000000001'));
select matches((select v from inv1_t where k = 'a'), '^[A-HJ-NP-Z2-9]{8}$', 'INVITE-1: her code is 8 characters with no lookalikes');
select is(public.my_friend_link('9a1f0000-0000-4000-8000-000000000001'), (select v from inv1_t where k = 'a'),
  'INVITE-1: asking again gives the same code');
select throws_ok($$ select public.my_friend_link('9a1f0000-0000-4000-8000-000000000002') $$, '42501', 'friend_invites_off',
  'INVITE-1: no code where the Space has invites off');
reset role;
select pg_temp.act_as('9a1f0000-0000-4000-8000-0000000000e1');
insert into inv1_t values ('e', public.my_friend_link('9a1f0000-0000-4000-8000-000000000001'));
reset role;

-- 2. Who invited whom ---------------------------------------------------------------------------------------------------
select pg_temp.act_as('9a1f0000-0000-4000-8000-0000000000b1');
select is(public.join_space('inv1-join', (select lower(v) from inv1_t where k = 'a')), '9a1f0000-0000-4000-8000-000000000001'::uuid,
  'INVITE-1: B joins with A''s code (any case)');
reset role;
select is((select inviter_id::text || '/' || status from public.friend_invites where invitee_id = '9a1f0000-0000-4000-8000-0000000000b1'),
  '9a1f0000-0000-4000-8000-0000000000a1/joined', 'INVITE-1: A is recorded as B''s inviter');

-- A second inviter is ignored: B leaves and rejoins with E's code.
update public.memberships set status = 'left' where user_id = '9a1f0000-0000-4000-8000-0000000000b1';
select pg_temp.act_as('9a1f0000-0000-4000-8000-0000000000b1');
select lives_ok($$ select public.join_space('inv1-join', (select v from inv1_t where k = 'e')) $$, 'INVITE-1: B rejoins with E''s code');
reset role;
select is((select string_agg(inviter_id::text, ',') from public.friend_invites where invitee_id = '9a1f0000-0000-4000-8000-0000000000b1'),
  '9a1f0000-0000-4000-8000-0000000000a1', 'INVITE-1: the first inviter stays; a second is ignored');

-- Self-invite, moved member, unknown code, Space off: the join works, no inviter.
select is(private.record_friend_invite('9a1f0000-0000-4000-8000-000000000001', '9a1f0000-0000-4000-8000-0000000000a1',
  (select v from inv1_t where k = 'a')), false, 'INVITE-1: her own code records nothing');
select pg_temp.act_as('9a1f0000-0000-4000-8000-0000000000d1');
select lives_ok($$ select public.join_space('inv1-join', (select v from inv1_t where k = 'a')) $$, 'INVITE-1: a moved member joins');
reset role;
select pg_temp.act_as('9a1f0000-0000-4000-8000-000000000011');
select lives_ok($$ select public.join_space('inv1-join', 'ZZZZZZZZ') $$, 'INVITE-1: an unknown code doesn''t stop the join');
reset role;
select pg_temp.act_as('9a1f0000-0000-4000-8000-000000000012');
select lives_ok($$ select public.join_space('inv1-join-off', (select v from inv1_t where k = 'a')) $$, 'INVITE-1: a join where invites are off works');
reset role;
select is((select count(*)::int from public.friend_invites where invitee_id in
  ('9a1f0000-0000-4000-8000-0000000000d1', '9a1f0000-0000-4000-8000-000000000011', '9a1f0000-0000-4000-8000-000000000012')), 0,
  'INVITE-1: no inviter for a moved member, an unknown code, or a Space with invites off');

-- C and F join with A's code too.
select pg_temp.act_as('9a1f0000-0000-4000-8000-0000000000c1');
select public.join_space('inv1-join', (select v from inv1_t where k = 'a'));
reset role;
select pg_temp.act_as('9a1f0000-0000-4000-8000-0000000000f1');
select public.join_space('inv1-join', (select v from inv1_t where k = 'a'));
reset role;

-- 3. The 50 coins, once -------------------------------------------------------------------------------------------------
select is(pg_temp.coins('9a1f0000-0000-4000-8000-0000000000a1', '9a1f0000-0000-4000-8000-0000000000b1'), 0,
  'INVITE-1: no coins while B is only in her trial');
select is(pg_temp.pay('inv1_b_1', '9a1f0000-0000-4000-8000-0000000000b1'), 'applied', 'INVITE-1: B''s first membership payment succeeds');
select is(pg_temp.coins('9a1f0000-0000-4000-8000-0000000000a1', '9a1f0000-0000-4000-8000-0000000000b1'), 50,
  'INVITE-1: A gets 50 coins');
select is((select status from public.friend_invites where invitee_id = '9a1f0000-0000-4000-8000-0000000000b1'), 'paid',
  'INVITE-1: the invite reads paid');
select is((select title || ' | ' || url from public.notifications where user_id = '9a1f0000-0000-4000-8000-0000000000a1'
            and dedupe_key = 'invite:9a1f0000-0000-4000-8000-0000000000b1'),
  'Bisi paid: +50 coins | /you/invite', 'INVITE-1: A gets one in-app notification');
select is(public.apply_payment_success('inv1_b_1', '{"status":"success","amount":500000,"currency":"NGN"}'::jsonb), 'already',
  'INVITE-1: the same payment arriving again is already counted');
select is(pg_temp.pay('inv1_b_2', '9a1f0000-0000-4000-8000-0000000000b1'), 'applied', 'INVITE-1: B pays a second month');
select is(pg_temp.coins('9a1f0000-0000-4000-8000-0000000000a1', '9a1f0000-0000-4000-8000-0000000000b1'), 50,
  'INVITE-1: still 50 after a retry and a second payment');

-- 4. Refunds ------------------------------------------------------------------------------------------------------------
-- C: a partial refund keeps the coins.
select pg_temp.pay('inv1_c_1', '9a1f0000-0000-4000-8000-0000000000c1');
select public.apply_payment_reversal('inv1_c_1', 'refund', 100000);
select is(pg_temp.coins('9a1f0000-0000-4000-8000-0000000000a1', '9a1f0000-0000-4000-8000-0000000000c1'), 50,
  'INVITE-1: a partial refund keeps the 50');

-- B: a full refund of the first payment takes them back.
select public.apply_payment_reversal('inv1_b_1', 'refund', 500000);
select is(pg_temp.coins('9a1f0000-0000-4000-8000-0000000000a1', '9a1f0000-0000-4000-8000-0000000000b1'), 0,
  'INVITE-1: a full refund of the friend''s first payment takes the 50 back');
select is((select status from public.friend_invites where invitee_id = '9a1f0000-0000-4000-8000-0000000000b1'), 'refunded',
  'INVITE-1: the invite reads refunded');

-- F: A has spent most of her coins before F's payment is refunded; the rest is forgiven, never below 0.
select pg_temp.pay('inv1_f_1', '9a1f0000-0000-4000-8000-0000000000f1');
insert into public.coin_ledger (space_id, user_id, amount, reason, key)
values ('9a1f0000-0000-4000-8000-000000000001', '9a1f0000-0000-4000-8000-0000000000a1',
        -(pg_temp.balance('9a1f0000-0000-4000-8000-0000000000a1') - 20), 'Coin shop: test', 'shop:inv1-test');
select is(pg_temp.balance('9a1f0000-0000-4000-8000-0000000000a1'), 20, 'INVITE-1: A spends all but 20 coins');
select lives_ok($$ select public.apply_payment_reversal('inv1_f_1', 'chargeback', 500000) $$,
  'INVITE-1: F''s chargeback goes through even though A has spent the coins');
select is(pg_temp.balance('9a1f0000-0000-4000-8000-0000000000a1'), 0, 'INVITE-1: A keeps 0, not below');
select is((select amount from public.coin_ledger where key = 'invite:9a1f0000-0000-4000-8000-0000000000f1:f1'), 30,
  'INVITE-1: the 30 she had already spent is forgiven');

-- 5. The website form keeps a real code and drops anything else.
update public.space_settings set open_seasons = array['inv1-season'] where space_id = '9a1f0000-0000-4000-8000-000000000001';
select public.register_website_season('inv1-season', 'Kemi', 'inv1-kemi@example.test', '+2348000000001', array['Fitness'],
  (select lower(v) from inv1_t where k = 'a'));
select public.register_website_season('inv1-season', 'Tunde', 'inv1-tunde@example.test', '+2348000000002', array['Fitness'], 'NOTACODE');
select is((select string_agg(first_name || ':' || coalesce(friend_code = (select v from inv1_t where k = 'a'), false)::text, ',' order by first_name)
             from public.website_registrations where email like 'inv1-%'),
  'Kemi:true,Tunde:false', 'INVITE-1: the website form keeps a real code and drops a made-up one');

-- 6. Who sees what -------------------------------------------------------------------------------------------------------
select pg_temp.act_as('9a1f0000-0000-4000-8000-0000000000a1');
select is((select string_agg((f ->> 'first_name') || ':' || (f ->> 'status'), ',' order by f ->> 'first_name')
             from jsonb_array_elements(public.my_friend_invites('9a1f0000-0000-4000-8000-000000000001') -> 'friends') f),
  'Bisi:refunded,Friend c1:paid,Friend f1:refunded', 'INVITE-1: A sees her friends by first name and status');
select throws_ok($$ select public.admin_friend_invites('9a1f0000-0000-4000-8000-000000000001') $$, '42501', 'not_allowed',
  'INVITE-1: a member can''t open the admin list');
reset role;
select pg_temp.act_as('9a1f0000-0000-4000-8000-0000000000e1');
select is((select count(*)::int from public.friend_invites), 0, 'INVITE-1: another member sees none of A''s invites');
reset role;
select pg_temp.act_as('9a1f0000-0000-4000-8000-0000000000aa');
select is(jsonb_array_length(public.admin_friend_invites('9a1f0000-0000-4000-8000-000000000001') -> 'invites'), 3,
  'INVITE-1: the owner sees every invite in the Space');
reset role;

select * from finish();
rollback;
