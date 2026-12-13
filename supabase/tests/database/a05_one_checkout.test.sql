-- A-05 (#334): one checkout at a time. The two-session race is supabase/tests/a05_two_checkouts_local.sh;
-- this guards the rules one call at a time, so a later redefinition of begin_membership_payment that
-- drops them fails here.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(8);

insert into auth.users (id, email) values ('a0500000-0000-4000-8000-0000000000e1', 'a05-u1@example.test');
insert into public.spaces (id, slug, name) values ('a0500000-0000-4000-8000-0000000000a1', 'a05-pay', 'A-05 pay');
insert into public.memberships (space_id, user_id) values ('a0500000-0000-4000-8000-0000000000a1', 'a0500000-0000-4000-8000-0000000000e1');
insert into public.member_plans (space_id, name, amount_kobo, trial_days) values ('a0500000-0000-4000-8000-0000000000a1', 'Monthly', 500000, 10);

create temp table first as
select public.begin_membership_payment('a0500000-0000-4000-8000-0000000000a1', 'a0500000-0000-4000-8000-0000000000e1', 'a05-u1@example.test') j;

select throws_ok($$ select public.begin_membership_payment('a0500000-0000-4000-8000-0000000000a1', 'a0500000-0000-4000-8000-0000000000e1', 'a05-u1@example.test') $$,
  'P0001', 'checkout_open', 'A-05: a second start before Paystack answers the first is refused');

select public.save_checkout_access((select j ->> 'reference' from first), 'qa-access-a05');
create temp table again as
select public.begin_membership_payment('a0500000-0000-4000-8000-0000000000a1', 'a0500000-0000-4000-8000-0000000000e1', 'a05-u1@example.test') j;
select is((select j ->> 'reference' from again), (select j ->> 'reference' from first), 'A-05: once Paystack answered, a second start reuses the same reference');
select is((select j ->> 'access_code' from again), 'qa-access-a05', 'A-05: and the saved access code, so the same transaction reopens');
select is((select count(*)::int from public.payments where user_id = 'a0500000-0000-4000-8000-0000000000e1' and status = 'pending'), 1,
  'A-05: one pending payment');

-- The price changed since: the old checkout can't be paid at that price, so a new one replaces it.
update public.member_plans set amount_kobo = 600000 where space_id = 'a0500000-0000-4000-8000-0000000000a1';
create temp table repriced as
select public.begin_membership_payment('a0500000-0000-4000-8000-0000000000a1', 'a0500000-0000-4000-8000-0000000000e1', 'a05-u1@example.test') j;
select results_eq(
  $$ select status::text, amount_kobo from public.payments where user_id = 'a0500000-0000-4000-8000-0000000000e1' order by created_at, amount_kobo $$,
  $$ values ('abandoned', 500000::bigint), ('pending', 600000::bigint) $$, 'A-05: a checkout for an old price is abandoned before a new one opens');

-- A card renewal being charged refuses a checkout by hand.
update public.payments set status = 'abandoned' where user_id = 'a0500000-0000-4000-8000-0000000000e1' and status = 'pending';
insert into public.payments (space_id, user_id, reference, amount_kobo, currency, kind, status, created_at)
values ('a0500000-0000-4000-8000-0000000000a1', 'a0500000-0000-4000-8000-0000000000e1', 'wmt_ra05test', 600000, 'NGN', 'membership', 'pending', private.rules_now());
select throws_ok($$ select public.begin_membership_payment('a0500000-0000-4000-8000-0000000000a1', 'a0500000-0000-4000-8000-0000000000e1', 'a05-u1@example.test') $$,
  'P0001', 'renewal_pending', 'A-05: a pending card renewal refuses a new checkout');

-- Only the Worker saves an access code.
select set_config('request.jwt.claims', json_build_object('sub', 'a0500000-0000-4000-8000-0000000000e1', 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok($$ select public.save_checkout_access('wmt_x', 'y') $$, '42501', null, 'A-05: a member can''t save an access code');
select throws_ok($$ select * from private.checkout_access $$, '42501', null, 'A-05: nor read the saved codes');
reset role;

select * from finish();
rollback;
