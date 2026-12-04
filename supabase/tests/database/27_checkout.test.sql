-- PAY-02: begin_membership_payment, the Worker's first step of join and pay. A member gets an open
-- invoice and a pending payment with our own reference; nothing is granted until the verified
-- webhook applies it; a member already paid up can't start another; only the Worker (service role)
-- may call it; abandon_payment voids what Paystack wouldn't start. Own rows only (F-09).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(12);

select set_config('wmt.test_now', '2027-03-10 09:00+00', true);
insert into auth.users (id, email) values
  ('f2000000-0000-4000-8000-0000000000e1', 'p2-u1@example.test'),
  ('f2000000-0000-4000-8000-0000000000e2', 'p2-u2@example.test');
insert into public.spaces (id, slug, name) values ('f2000000-0000-4000-8000-0000000000a1', 'p2-pay', 'Pay');
insert into public.memberships (space_id, user_id) values ('f2000000-0000-4000-8000-0000000000a1', 'f2000000-0000-4000-8000-0000000000e1');
insert into public.member_plans (space_id, name, amount_kobo, trial_days) values
  ('f2000000-0000-4000-8000-0000000000a1', 'Monthly', 500000, 10);

create temp table started as
select public.begin_membership_payment('f2000000-0000-4000-8000-0000000000a1', 'f2000000-0000-4000-8000-0000000000e1', 'p2-u1@example.test') j;

select ok((select j ->> 'reference' from started) ~ '^wmt_[0-9a-f]{32}$', 'our own reference, sent to Paystack');
select results_eq(
  $$ select p.status::text, p.amount_kobo, p.currency, i.status, i.amount_kobo
       from public.payments p join public.invoices i on i.id = p.invoice_id
      where p.reference = (select j ->> 'reference' from started) $$,
  $$ values ('pending', 500000::bigint, 'NGN', 'open', 500000::bigint) $$, 'a pending payment for the plan''s amount, on an open invoice');
select is((select count(*)::int from public.subscriptions where user_id = 'f2000000-0000-4000-8000-0000000000e1'), 0,
  'nothing is granted yet (closing the popup early grants nothing)');
select is((select email from public.billing_customers where user_id = 'f2000000-0000-4000-8000-0000000000e1'), 'p2-u1@example.test',
  'the email Paystack bills');

-- The verified webhook arrives: now the membership starts.
select is(public.apply_payment_success((select j ->> 'reference' from started),
  jsonb_build_object('status', 'success', 'amount', 500000, 'currency', 'NGN', 'channel', 'card', 'paid_at', '2027-03-10T09:05:00Z',
                     'id', 4200000001, 'customer', jsonb_build_object('customer_code', 'CUS_p2test', 'email', 'p2-u1@example.test'))),
  'applied', 'the webhook applies it');
select is((select status::text from public.subscriptions where user_id = 'f2000000-0000-4000-8000-0000000000e1'), 'active', 'then she is a member');
select throws_ok($$ select public.begin_membership_payment('f2000000-0000-4000-8000-0000000000a1', 'f2000000-0000-4000-8000-0000000000e1', 'p2-u1@example.test') $$,
  'P0001', 'already_paid', 'paid up for a month: nothing to pay now');

-- Refusals ---------------------------------------------------------------------------------------
select throws_ok($$ select public.begin_membership_payment('f2000000-0000-4000-8000-0000000000a1', 'f2000000-0000-4000-8000-0000000000e2', 'p2-u2@example.test') $$,
  '42501', 'not_allowed', 'not for someone outside the Space');
select throws_ok($$ select public.begin_membership_payment('f2000000-0000-4000-8000-0000000000a1', 'f2000000-0000-4000-8000-0000000000e1', ' ') $$,
  '22023', 'no_email', 'not without an email');

-- Paystack wouldn't start one: it's abandoned and its invoice void; a paid one is never touched.
-- Within a week of the end of her month, she may pay again.
update public.subscriptions set current_period_end = '2027-03-14 09:05+00' where user_id = 'f2000000-0000-4000-8000-0000000000e1';
create temp table second as
select public.begin_membership_payment('f2000000-0000-4000-8000-0000000000a1', 'f2000000-0000-4000-8000-0000000000e1', 'p2-u1@example.test') j;
select public.abandon_payment((select j ->> 'reference' from second), 'initialize: HTTP 400');
select public.abandon_payment((select j ->> 'reference' from started), 'should not apply');
select results_eq(
  $$ select p.reference = (select j ->> 'reference' from second), p.status::text, i.status
       from public.payments p join public.invoices i on i.id = p.invoice_id
      where p.user_id = 'f2000000-0000-4000-8000-0000000000e1' order by 1 $$,
  $$ values (false, 'success', 'paid'), (true, 'abandoned', 'void') $$, 'abandoned and void; the paid one untouched');

-- Only the Worker -------------------------------------------------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', 'f2000000-0000-4000-8000-0000000000e1', 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok($$ select public.begin_membership_payment('f2000000-0000-4000-8000-0000000000a1', 'f2000000-0000-4000-8000-0000000000e1', 'x@example.test') $$,
  '42501', null, 'a member can''t start one directly (only the Worker)');
select throws_ok($$ select public.abandon_payment('anything', 'x') $$, '42501', null, 'nor abandon one');
reset role;

select * from finish();
rollback;
