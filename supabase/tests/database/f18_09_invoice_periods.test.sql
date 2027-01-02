-- F18-09: a Paystack payment records the period it bought on its invoice, at checkout during a
-- trial and on a card renewal, so the paid-through date can be rebuilt from paid invoices.
-- Synthetic data only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(5);
-- The restore test runs this on a copy of a live group too: other people's renewals mustn't be claimed first. Rolls back.
update public.subscriptions set next_charge_at = null where next_charge_at is not null;

select set_config('wmt.test_now', '2027-03-11 09:00+00', true) is null;
insert into auth.users (id, email) values ('f1809000-0000-4000-8000-0000000000e1', 'f18-09@example.test');
insert into public.spaces (id, slug, name) values ('f1809000-0000-4000-8000-0000000000a1', 'f18-09', 'F18-09, disposable');
insert into public.memberships (space_id, user_id) values ('f1809000-0000-4000-8000-0000000000a1', 'f1809000-0000-4000-8000-0000000000e1');
insert into public.member_plans (id, space_id, name, amount_kobo) values ('f1809000-0000-4000-8000-0000000000b1', 'f1809000-0000-4000-8000-0000000000a1', 'Monthly', 500000);
insert into public.subscriptions (id, space_id, user_id, plan_id, status, trial_ends_at) values
  ('f1809000-0000-4000-8000-0000000000f1', 'f1809000-0000-4000-8000-0000000000a1', 'f1809000-0000-4000-8000-0000000000e1', 'f1809000-0000-4000-8000-0000000000b1',
   'trialing', '2027-03-12 22:00+00');

-- Checkout during the trial, paid by a reusable card.
create temp table f18_09_c as select public.begin_membership_payment('f1809000-0000-4000-8000-0000000000a1', 'f1809000-0000-4000-8000-0000000000e1', 'f18-09@example.test') j;
select public.apply_payment_success((select j ->> 'reference' from f18_09_c), jsonb_build_object('status', 'success', 'amount', 500000, 'currency', 'NGN',
  'id', 909001, 'paid_at', '2027-03-11 09:05+00', 'channel', 'card', 'customer', jsonb_build_object('customer_code', 'CUS_f1809', 'email', 'f18-09@example.test'),
  'authorization', jsonb_build_object('authorization_code', 'AUTH_f1809', 'reusable', true, 'brand', 'visa', 'last4', '4081', 'exp_month', '12', 'exp_year', '2030')));
select is((select to_char(period_start at time zone 'UTC', 'DD Mon') || '-' || to_char(period_end at time zone 'UTC', 'DD Mon') from public.invoices
            where id = (select invoice_id from public.payments where reference = (select j ->> 'reference' from f18_09_c))),
  '12 Mar-12 Apr', 'F18-09: a checkout during a trial records the month it paid for on its invoice');

-- The card renewal a month later.
select set_config('wmt.test_now', '2027-04-12 22:10+00', true) is null;
create temp table f18_09_r as select * from public.claim_renewals(5) where subscription_id = 'f1809000-0000-4000-8000-0000000000f1';
select is((select count(*)::int from f18_09_r), 1, 'F18-09: the renewal is charged to the saved card');
select public.apply_payment_success((select reference from f18_09_r), jsonb_build_object('status', 'success', 'amount', 500000, 'currency', 'NGN',
  'id', 909002, 'paid_at', '2027-04-12 22:12+00', 'channel', 'card'));
select is((select to_char(period_start at time zone 'UTC', 'DD Mon') || '-' || to_char(period_end at time zone 'UTC', 'DD Mon') from public.invoices
            where id = (select invoice_id from public.payments where reference = (select reference from f18_09_r))),
  '12 Apr-12 May', 'F18-09: a card renewal records the next month on its invoice');
select is((select count(*)::int from public.invoices where user_id = 'f1809000-0000-4000-8000-0000000000e1' and status = 'paid' and period_start is null), 0,
  'F18-09: no paid invoice of hers is left without its period');
select is((select max(period_end) from public.invoices where user_id = 'f1809000-0000-4000-8000-0000000000e1' and status = 'paid'),
          (select current_period_end from public.subscriptions where id = 'f1809000-0000-4000-8000-0000000000f1'),
  'F18-09: her paid-through date is the latest paid invoice''s end');

select * from finish();
rollback;
