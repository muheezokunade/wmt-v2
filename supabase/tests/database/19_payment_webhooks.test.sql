-- PAY-03: the Paystack webhook. Done when: replaying the same webhook 5 times changes nothing after
-- the first. Also: amounts must match, unknown references are ignored, and only the Worker can call
-- these functions. Own rows only (F-09 restore test).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(14);

insert into auth.users (id, email) values ('f3000000-0000-4000-8000-0000000000e1'::uuid, 'p3-u1@example.test');
insert into public.spaces (id, slug, name) values ('f3000000-0000-4000-8000-0000000000a1', 'p3-pay', 'Pay');
insert into public.memberships (space_id, user_id) values ('f3000000-0000-4000-8000-0000000000a1', 'f3000000-0000-4000-8000-0000000000e1');
insert into public.member_plans (id, space_id, name, amount_kobo, trial_days) values
  ('f3000000-0000-4000-8000-0000000000b1', 'f3000000-0000-4000-8000-0000000000a1', 'Monthly', 500000, 10);
insert into public.invoices (id, space_id, user_id, amount_kobo) values
  ('f3000000-0000-4000-8000-0000000000c1', 'f3000000-0000-4000-8000-0000000000a1', 'f3000000-0000-4000-8000-0000000000e1', 500000);
insert into public.payments (id, space_id, user_id, invoice_id, reference, amount_kobo) values
  ('f3000000-0000-4000-8000-0000000000d1', 'f3000000-0000-4000-8000-0000000000a1', 'f3000000-0000-4000-8000-0000000000e1',
   'f3000000-0000-4000-8000-0000000000c1', 'p3-test-0001', 500000),
  ('f3000000-0000-4000-8000-0000000000d2', 'f3000000-0000-4000-8000-0000000000a1', 'f3000000-0000-4000-8000-0000000000e1',
   null, 'p3-test-0002', 500000);

create function pg_temp.verified(p_amount bigint default 500000) returns jsonb language sql as $$
  select jsonb_build_object('status', 'success', 'amount', p_amount, 'currency', 'NGN', 'channel', 'card', 'fees', 17500,
    'paid_at', '2027-03-10T10:00:00Z', 'id', 4100000001, 'gateway_response', 'Approved',
    'customer', jsonb_build_object('customer_code', 'CUS_p3test', 'email', 'p3-u1@example.test'),
    'authorization', jsonb_build_object('authorization_code', 'AUTH_p3test', 'reusable', true, 'brand', 'visa', 'last4', '4081',
                                        'exp_month', '12', 'exp_year', '2030', 'signature', 'SIG_p3test', 'bank', 'TEST BANK'))
$$;

-- The webhook arrives five times -----------------------------------------------------------------------
-- Five separate deliveries (one statement each, as five webhook calls would be).
create temp table arrivals (is_new boolean);
insert into pg_temp.arrivals select r.is_new from public.record_webhook_event('charge.success', 'charge.success:p3-test-0001', true, '{"data": {"reference": "p3-test-0001"}}') r;
insert into pg_temp.arrivals select r.is_new from public.record_webhook_event('charge.success', 'charge.success:p3-test-0001', true, '{"data": {"reference": "p3-test-0001"}}') r;
insert into pg_temp.arrivals select r.is_new from public.record_webhook_event('charge.success', 'charge.success:p3-test-0001', true, '{"data": {"reference": "p3-test-0001"}}') r;
insert into pg_temp.arrivals select r.is_new from public.record_webhook_event('charge.success', 'charge.success:p3-test-0001', true, '{"data": {"reference": "p3-test-0001"}}') r;
insert into pg_temp.arrivals select r.is_new from public.record_webhook_event('charge.success', 'charge.success:p3-test-0001', true, '{"data": {"reference": "p3-test-0001"}}') r;
select results_eq($$ select is_new, count(*)::int from pg_temp.arrivals group by is_new order by is_new $$,
  $$ values (false, 4), (true, 1) $$, 'the event arrives 5 times: new once; the four replays are recognised');
select is((select count(*)::int from public.webhook_events where event_key = 'charge.success:p3-test-0001'), 1, 'one stored event');

select results_eq(
  $$ select r, count(*)::int from (select public.apply_payment_success('p3-test-0001', pg_temp.verified()) r from generate_series(1, 5)) x
      group by r order by r $$,
  $$ values ('already', 4), ('applied', 1) $$, 'applied once; four times nothing to do');
select results_eq(
  $$ select status::text, paystack_id, channel::text, fees_kobo, verified_at is not null from public.payments where reference = 'p3-test-0001' $$,
  $$ values ('success', 4100000001::bigint, 'card', 17500::bigint, true) $$, 'the payment is paid and verified');
select results_eq(
  $$ select status::text, current_period_start, current_period_end from public.subscriptions where user_id = 'f3000000-0000-4000-8000-0000000000e1' $$,
  $$ values ('active', '2027-03-10 10:00+00'::timestamptz, '2027-04-10 10:00+00'::timestamptz) $$,
  'one membership, active for one month from the payment');
select is((select status from public.invoices where id = 'f3000000-0000-4000-8000-0000000000c1'), 'paid', 'the invoice is paid');
select results_eq(
  $$ select card_brand, last4, reusable, is_default from public.payment_methods where authorization_code = 'AUTH_p3test' $$,
  $$ values ('visa', '4081', true, true) $$, 'the reusable card is saved once (last four only)');
select is((select paystack_customer_code from public.billing_customers where user_id = 'f3000000-0000-4000-8000-0000000000e1'), 'CUS_p3test',
  'and the Paystack customer');
select is((select count(*)::int from public.audit_log where action = 'payment.succeeded' and target_id = 'f3000000-0000-4000-8000-0000000000d1'), 1,
  'one audit line');
select is((select coalesce(sum(1), 0)::int from public.subscriptions where user_id = 'f3000000-0000-4000-8000-0000000000e1'), 1,
  'and never a second membership');

-- What isn't applied ------------------------------------------------------------------------------------
select is(public.apply_payment_success('p3-test-0002', pg_temp.verified(400000)), 'mismatch', 'a different amount is not applied');
select is((select status::text from public.payments where reference = 'p3-test-0002'), 'pending', 'and the payment stays pending');
select is(public.apply_payment_success('someone-elses-ref', pg_temp.verified()), 'unknown', 'a reference that isn''t ours is ignored');

-- Only the Worker -------------------------------------------------------------------------------------------
set local role authenticated;
select throws_ok($$ select public.apply_payment_success('p3-test-0002', pg_temp.verified()) $$, '42501', null,
  'members can''t mark payments paid');

select * from finish();
rollback;
