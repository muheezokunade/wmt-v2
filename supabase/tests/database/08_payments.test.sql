-- PAY-01 done when: payment tables have RLS and amounts are in kobo. Also: members see only
-- their own billing, raw webhooks are never readable, references are unique, paid amounts can't
-- change, a success must be verified, one live membership per member.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(21);

-- Amounts are whole kobo in bigint ---------------------------------------------------------
select col_type_is('public', 'payments', 'amount_kobo', 'bigint', 'payments.amount_kobo is bigint kobo');
select col_type_is('public', 'invoices', 'amount_kobo', 'bigint', 'invoices.amount_kobo is bigint kobo');
select col_type_is('public', 'refunds', 'amount_kobo', 'bigint', 'refunds.amount_kobo is bigint kobo');
select col_type_is('public', 'member_plans', 'amount_kobo', 'bigint', 'member_plans.amount_kobo is bigint kobo');
select is_empty(
  $$ select table_name::text || '.' || column_name::text from information_schema.columns
      where table_schema = 'public'
        and table_name in ('billing_customers', 'payment_methods', 'member_plans', 'subscriptions', 'invoices', 'payments', 'refunds', 'webhook_events')
        and (column_name like '%amount%' or column_name like '%fee%' or column_name like '%price%')
        and data_type <> 'bigint' $$,
  'no money column is anything but bigint kobo');
select is_empty(
  $$ select c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
        and c.relname in ('billing_customers', 'payment_methods', 'member_plans', 'subscriptions', 'invoices', 'payments', 'refunds', 'webhook_events') $$,
  'every payments table has RLS on');

-- The WMT plan comes from WMT's settings (F-10, C19) ---------------------------------------
select results_eq(
  $$ select amount_kobo, trial_days::int, interval_months::int from public.member_plans p join public.spaces s on s.id = p.space_id where s.slug = 'wmt' and p.active $$,
  $$ values (500000::bigint, 10, 1) $$,
  'WMT sells NGN 5,000 (500000 kobo) a month with a 10-day trial');

-- Fixtures: Space P with owner o, members m1 and m2; Space Q with admin q -------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'po@example.test'),
  ('00000000-0000-0000-0000-0000000000e2', 'pm1@example.test'),
  ('00000000-0000-0000-0000-0000000000e3', 'pm2@example.test'),
  ('00000000-0000-0000-0000-0000000000e4', 'qa@example.test');
insert into public.spaces (id, slug, name) values
  ('00000000-0000-0000-0000-0000000000b1', 'pay-p', 'P'), ('00000000-0000-0000-0000-0000000000b2', 'pay-q', 'Q');
insert into public.memberships (space_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000e1', 'owner'),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000e2', 'member'),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000e3', 'member'),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000e4', 'admin');
insert into public.member_plans (id, space_id, name, amount_kobo, trial_days) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b1', 'P plan', 500000, 10);
insert into public.billing_customers (id, space_id, user_id, email) values
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000e2', 'pm1@example.test'),
  ('00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000e3', 'pm2@example.test');
insert into public.payment_methods (space_id, customer_id, authorization_code, card_brand, last4, exp_month, exp_year, reusable, is_default) values
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000d2', 'AUTH_test_m1', 'visa', '4081', 12, 2030, true, true);
insert into public.subscriptions (id, space_id, user_id, plan_id, status) values
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000c1', 'active'),
  ('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000c1', 'trialing');
insert into public.payments (space_id, user_id, reference, amount_kobo, status, paid_at, verified_at) values
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000e2', 'wmt-test-0001', 500000, 'success', now(), now()),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000e3', 'wmt-test-0002', 500000, 'pending', null, null);
insert into public.webhook_events (event, event_key, signature_ok, payload) values
  ('charge.success', 'charge.success:wmt-test-0001', true, '{"data": {"reference": "wmt-test-0001"}}');

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

-- A member ---------------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000e2');
select results_eq($$ select reference from public.payments $$, $$ values ('wmt-test-0001'::text) $$,
  'a member sees only their own payments');
select results_eq($$ select status::text from public.subscriptions $$, $$ values ('active'::text) $$,
  'and only their own membership');
select results_eq($$ select last4 from public.payment_methods $$, $$ values ('4081'::text) $$,
  'they see their saved card''s last four digits');
select throws_ok($$ select authorization_code from public.payment_methods $$, '42501', null,
  'but never the authorization code that charges it');
select throws_ok($$ select id from public.webhook_events $$, '42501', null, 'raw Paystack webhooks are never readable');
select throws_ok(
  $$ insert into public.payments (space_id, user_id, reference, amount_kobo)
     values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000e2', 'self-made-01', 100) $$,
  '42501', null, 'members can''t record payments (only the payment Worker can)');
select throws_ok($$ update public.subscriptions set status = 'active' $$, '42501', null,
  'members can''t change their own membership');
reset role;

-- The Space owner, and an admin of another Space --------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000e1');
select is((select count(*) from public.payments), 2::bigint, 'the Space owner sees every payment in their Space (A-03)');
reset role;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000e4');
select is_empty($$ select id from public.payments $$, 'an admin of another Space sees none of them');
reset role;

-- Rules the database keeps -----------------------------------------------------------------
select throws_ok(
  $$ insert into public.payments (space_id, user_id, reference, amount_kobo)
     values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000e3', 'wmt-test-0001', 500000) $$,
  '23505', null, 'a payment reference is used once: a retry can''t record a payment twice');
select throws_ok(
  $$ insert into public.webhook_events (event, event_key, signature_ok, payload)
     values ('charge.success', 'charge.success:wmt-test-0001', true, '{}') $$,
  '23505', null, 'the same webhook event is stored once (PAY-03)');
select throws_ok($$ update public.payments set amount_kobo = 100 where reference = 'wmt-test-0001' $$,
  '42501', 'payment_fields_are_fixed', 'a recorded amount can''t be changed');
select throws_ok($$ update public.payments set status = 'success' where reference = 'wmt-test-0002' $$,
  '23514', null, 'a payment can''t be marked successful without being verified with Paystack');
select throws_ok(
  $$ insert into public.subscriptions (space_id, user_id, plan_id)
     values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000c1') $$,
  '23505', null, 'one live membership per member per Space');

select * from finish();
rollback;
