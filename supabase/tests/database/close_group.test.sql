-- SPACES-EXIT: an owner closes their group and opens it again. Own rows only (1eb-*); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(35);

create function pg_temp.u(n int) returns uuid language sql as $$ select ('1eb00000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.sp(n int default 1) returns uuid language sql as $$ select ('1eb00000-0000-4000-8000-0000000000a' || n)::uuid $$;
create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claims', case when n = 0 then '{}' else json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', 'aal2')::text end, true) $$;
create function pg_temp.at(t text) returns void language sql as $$ select set_config('wmt.test_now', t, true) $$;
insert into auth.users (id, email) select pg_temp.u(n), '1eb-' || n || '@example.test' from generate_series(1, 5) n;
update public.profiles set first_name = 'Synth' || right(id::text, 1), time_zone = 'Africa/Lagos', adult_confirmed_at = now() where id::text like '1eb00000-%';
select pg_temp.at('2027-03-10 11:00:00+00');
insert into public.spaces (id, slug, name, created_by) values (pg_temp.sp(1), '1eb-one', 'Sample Circle', pg_temp.u(1)), (pg_temp.sp(2), '1eb-two', 'Second Circle', pg_temp.u(1));
insert into public.space_settings (space_id) values (pg_temp.sp(1)), (pg_temp.sp(2));
-- 1 owns both; 2 is an admin; 3 pays by card; 4 has something owed; 5 isn't in it.
insert into public.memberships (space_id, user_id, role, created_at) select pg_temp.sp(), pg_temp.u(n), (case n when 1 then 'owner' when 2 then 'admin' else 'member' end)::public.space_role, '2027-03-08 09:00+00' from generate_series(1, 4) n;
insert into public.memberships (space_id, user_id, role) values (pg_temp.sp(2), pg_temp.u(1), 'owner');
insert into public.member_plans (id, space_id, name, amount_kobo, trial_days) values ('1eb00000-0000-4000-8000-0000000000d1', pg_temp.sp(), 'Monthly', 300000, 7);
delete from public.subscriptions where space_id = pg_temp.sp();
insert into public.billing_customers (id, space_id, user_id, email) values ('1eb00000-0000-4000-8000-0000000000c1', pg_temp.sp(), pg_temp.u(3), '1eb-3@example.test');
insert into public.payment_methods (id, space_id, customer_id, authorization_code, channel, reusable, is_default) values ('1eb00000-0000-4000-8000-0000000000b1', pg_temp.sp(), '1eb00000-0000-4000-8000-0000000000c1', 'AUTH_1eb', 'card', true, true);
insert into public.subscriptions (space_id, user_id, plan_id, status, payment_method_id, current_period_start, current_period_end, next_charge_at)
values (pg_temp.sp(), pg_temp.u(3), '1eb00000-0000-4000-8000-0000000000d1', 'active', '1eb00000-0000-4000-8000-0000000000b1', '2027-02-15 09:00+00', '2027-03-15 09:00+00', '2027-03-15 09:00+00');
insert into public.goals (space_id, owner_id, month, pillar, title, target_value, target_unit) values (pg_temp.sp(), pg_temp.u(3), '2027-03-01', 'faith', 'Synthetic goal', 30, 'days');
insert into public.invites (space_id, code, role) values (pg_temp.sp(), '1eb-code', 'member');
create temp table before as select (select count(*) from public.goals where space_id = pg_temp.sp()) as goals, (select count(*) from public.memberships where space_id = pg_temp.sp()) as members;

-- Who can't, and what can't be closed.
select is(has_function_privilege('anon', 'public.close_space(uuid)', 'execute') or has_function_privilege('anon', 'public.reopen_space(uuid)', 'execute'), false, 'signed out, neither');
select is(has_function_privilege('authenticated', 'private.park_space(uuid)', 'execute') or has_function_privilege('authenticated', 'private.unpark_space(uuid)', 'execute'), false, 'and the shared work can''t be called directly');
select pg_temp.act_as(2);
select throws_ok($$ select public.close_space(pg_temp.sp()) $$, '42501', 'not_allowed', 'an admin can''t close it');
select pg_temp.act_as(5);
select throws_ok($$ select public.close_space(pg_temp.sp()) $$, '42501', 'not_allowed', 'nor can a stranger');
-- Their own second group stands in for WMT, which has its real owner on staging.
update public.spaces set slug = '1eb-real-wmt' where slug = 'wmt';
update public.spaces set slug = 'wmt' where id = pg_temp.sp(2);
select pg_temp.act_as(1);
select throws_ok($$ select public.close_space(pg_temp.sp(2)) $$, 'P0001', 'not_wmt', 'WMT is never closed this way, even by its owner');
update public.spaces set slug = '1eb-two' where id = pg_temp.sp(2);
update public.spaces set slug = 'wmt' where slug = '1eb-real-wmt';
insert into public.space_payouts (id, space_id, amount_kobo, prepared_by) values ('1eb00000-0000-4000-8000-0000000000f1', pg_temp.sp(), 100000, pg_temp.u(1));
select throws_ok($$ select public.close_space(pg_temp.sp()) $$, 'P0001', 'payout_in_progress', 'not while a payout is on its way');
delete from public.space_payouts where id = '1eb00000-0000-4000-8000-0000000000f1';

-- Closing asks for the owner's second sign-in step, as every owner action does.
create function pg_temp.one_step() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(1), 'role', 'authenticated', 'aal', 'aal1')::text, true) $$;
select pg_temp.one_step();
select throws_ok($$ select public.close_space(pg_temp.sp()) $$, '42501', 'not_allowed', 'without the second step, not even the owner closes it');
select pg_temp.act_as(1);

-- Closed.
select lives_ok($$ select public.close_space(pg_temp.sp()) $$, 'the owner closes it');
select is((select status || ' ' || closed_by_owner from public.spaces where id = pg_temp.sp()), 'suspended true', 'closed, by its owner');
select is((select status from public.spaces where id = pg_temp.sp(2)), 'active', 'and only that one');
select is((select string_agg(right(user_id::text, 1) || ': ' || body, ',' order by user_id) from public.notifications where space_id = pg_temp.sp() and title = 'Your group has closed'),
  (select string_agg(n || ': Sample Circle is closed for now. Your record is kept, and nothing is missed or charged while it’s closed.', ',' order by n) from generate_series(2, 4) n), 'everyone else in it is told');
select throws_ok($$ select public.close_space(pg_temp.sp()) $$, 'P0001', 'not_open', 'it can''t be closed twice');
select pg_temp.act_as(3);
select is(public.closed_by_owner(pg_temp.sp()), true, 'a member can see its owner closed it');
select throws_ok($$ insert into public.goals (space_id, owner_id, month, pillar, title, target_value, target_unit) values (pg_temp.sp(), pg_temp.u(3), '2027-03-01', 'faith', 'Another', 30, 'days') $$, 'P0001', 'space_paused', 'nobody can add to it');
select throws_ok($$ select public.reopen_space(pg_temp.sp()) $$, '42501', 'not_allowed', 'and a member can''t open it');
select pg_temp.act_as(5);
select is(public.closed_by_owner(pg_temp.sp()), false, 'a stranger is told nothing');
select throws_ok($$ select public.join_space('1eb-code') $$, null, null, 'nor can anyone join it');
select is((select (select count(*) from public.goals where space_id = pg_temp.sp()) = goals and (select count(*) from public.memberships where space_id = pg_temp.sp()) = members from before), true, 'nothing is deleted');

-- Ten days closed: no charge on what was the renewal date.
select pg_temp.act_as(0), pg_temp.at('2027-03-15 09:30:00+00');
select is((select count(*)::int from public.claim_renewals(50) where email like '1eb-%'), 0, 'no card is charged while it''s closed');
select pg_temp.at('2027-03-20 11:00:00+00'), pg_temp.act_as(1);
-- The page of a closed group is outside the admin pages, so its owner may not have been asked for the second step.
select pg_temp.one_step();
select is(private.mfa_verified(), false, 'signed in with one step only');
select lives_ok($$ select public.reopen_space(pg_temp.sp()) $$, 'the owner opens it again');
select pg_temp.act_as(1);
select is((select status || ' ' || closed_by_owner from public.spaces where id = pg_temp.sp()), 'active false', 'open');
select is((select next_charge_at from public.subscriptions where user_id = pg_temp.u(3)), '2027-03-25 09:00+00'::timestamptz, 'the renewal has moved on by the ten days');
select is((select current_period_end from public.subscriptions where user_id = pg_temp.u(3)), '2027-03-25 09:00+00'::timestamptz, 'and so has the paid time');
select is((select min(day) || ' ' || max(day) || ' ' || count(*) from public.free_days where space_id = pg_temp.sp()), '2027-03-10 2027-03-20 11', 'the days it was closed are free');
select is((select count(*)::int from public.notifications where space_id = pg_temp.sp() and title = 'Your group is open again'), 3, 'everyone else is told');
select is((select string_agg(action, ',' order by created_at, action) from public.audit_log where space_id = pg_temp.sp() and action in ('space.closed', 'space.reopened') and actor_id = pg_temp.u(1)), 'space.closed,space.reopened', 'both are in the audit log');
select throws_ok($$ select public.reopen_space(pg_temp.sp()) $$, 'P0001', 'not_closed', 'an open group can''t be opened');
select pg_temp.act_as(5);
select lives_ok($$ select public.join_space('1eb-code') $$, 'and people can join again');

-- One WMT paused is WMT's to open.
select pg_temp.act_as(0);
select private.park_space(pg_temp.sp(2));
select pg_temp.act_as(1);
select throws_ok($$ select public.reopen_space(pg_temp.sp(2)) $$, 'P0001', 'paused_by_wmt', 'its owner can''t open a group WMT paused');
select is(public.closed_by_owner(pg_temp.sp(2)), false, 'which isn''t shown as closed by them');
select throws_ok($$ select public.close_space(pg_temp.sp(2)) $$, 'P0001', 'not_open', 'or close it to get round that');
select private.unpark_space(pg_temp.sp(2));

-- The columns a member may write don't include this one.
select is(has_column_privilege('authenticated', 'public.spaces', 'closed_by_owner', 'update'), false, 'nobody sets it by hand');
select is((select count(*)::int from public.memberships where space_id = pg_temp.sp()), 5, 'four who were there, and the one who joined');
select is((select count(*)::int from public.payments where space_id = pg_temp.sp()), 0, 'and no payment was ever started');
select * from finish();
rollback;
