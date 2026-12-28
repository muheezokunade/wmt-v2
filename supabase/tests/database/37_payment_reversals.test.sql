-- PAY-08 (part 2): refunds, chargebacks, disputes and double payments. Own rows only (F-09).
-- u1: paid for March, refunded -> the month is taken back, past due with 5 days' grace.
-- u2: paid two months ahead, one refunded -> still active to the end of the first.
-- u3: pays twice in a day -> flagged for an admin.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(12);

select set_config('wmt.test_now', '2027-03-10 10:00+00', true);
insert into auth.users (id, email) values
  ('f8000000-0000-4000-8000-0000000000e1', 'p8-u1@example.test'),
  ('f8000000-0000-4000-8000-0000000000e2', 'p8-u2@example.test'),
  ('f8000000-0000-4000-8000-0000000000e3', 'p8-u3@example.test');
insert into public.spaces (id, slug, name) values ('f8000000-0000-4000-8000-0000000000a1', 'p8-refunds', 'Refunds');
insert into public.memberships (space_id, user_id)
select 'f8000000-0000-4000-8000-0000000000a1', u
  from unnest(array['f8000000-0000-4000-8000-0000000000e1', 'f8000000-0000-4000-8000-0000000000e2', 'f8000000-0000-4000-8000-0000000000e3']::uuid[]) u;
insert into public.member_plans (id, space_id, name, amount_kobo) values
  ('f8000000-0000-4000-8000-0000000000b1', 'f8000000-0000-4000-8000-0000000000a1', 'Monthly', 500000);
insert into public.subscriptions (id, space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at) values
  ('f8000000-0000-4000-8000-0000000000f1', 'f8000000-0000-4000-8000-0000000000a1', 'f8000000-0000-4000-8000-0000000000e1', 'f8000000-0000-4000-8000-0000000000b1',
   'active', '2027-03-01 10:00+00', '2027-04-01 10:00+00', '2027-04-01 10:00+00'),
  ('f8000000-0000-4000-8000-0000000000f2', 'f8000000-0000-4000-8000-0000000000a1', 'f8000000-0000-4000-8000-0000000000e2', 'f8000000-0000-4000-8000-0000000000b1',
   'active', '2027-03-01 10:00+00', '2027-05-01 10:00+00', '2027-05-01 10:00+00');
insert into public.payments (space_id, user_id, reference, amount_kobo, status, paid_at, verified_at) values
  ('f8000000-0000-4000-8000-0000000000a1', 'f8000000-0000-4000-8000-0000000000e1', 'p8-u1-march', 500000, 'success', '2027-03-01 10:00+00', '2027-03-01 10:00+00'),
  ('f8000000-0000-4000-8000-0000000000a1', 'f8000000-0000-4000-8000-0000000000e2', 'p8-u2-april', 500000, 'success', '2027-03-02 10:00+00', '2027-03-02 10:00+00'),
  ('f8000000-0000-4000-8000-0000000000a1', 'f8000000-0000-4000-8000-0000000000e2', 'p8-u2-partial', 500000, 'success', '2027-03-02 11:00+00', '2027-03-02 11:00+00');

-- A full refund of the month she's in.
select is(public.apply_payment_reversal('p8-u1-march', 'refund', 500000, 9001), 'applied', 'a processed refund is applied');
select results_eq($$ select p.status::text, r.status, r.amount_kobo from public.payments p join public.refunds r on r.payment_id = p.id where p.reference = 'p8-u1-march' $$,
  $$ values ('reversed', 'processed', 500000::bigint) $$, 'the payment is reversed, with its refund');
select results_eq($$ select status::text, current_period_end, grace_ends_at from public.subscriptions where id = 'f8000000-0000-4000-8000-0000000000f1' $$,
  $$ values ('past_due', '2027-03-10 10:00+00'::timestamptz, '2027-03-15 22:00+00'::timestamptz) $$,
  'the month is taken back: past due now, until 11pm on the 5th day (FEE-DEADLINE), to pay again');
select is(public.apply_payment_reversal('p8-u1-march', 'refund', 500000, 9001), 'already', 'the same refund twice changes nothing');
select is((select count(*)::int from public.refunds r join public.payments p on p.id = r.payment_id where p.reference = 'p8-u1-march'), 1, 'one refund row');

-- Paid ahead: refunding one month leaves the other.
select is(public.apply_payment_reversal('p8-u2-april', 'chargeback', 500000), 'applied', 'a lost chargeback is applied like a refund');
select results_eq($$ select status::text, current_period_end from public.subscriptions where id = 'f8000000-0000-4000-8000-0000000000f2' $$,
  $$ values ('active', '2027-04-01 10:00+00'::timestamptz) $$, 'paid two months ahead, one taken back: still active to the end of the first');
select is(public.apply_payment_reversal('p8-u2-partial', 'refund', 200000), 'applied', 'a partial refund');
select results_eq($$ select status::text from public.payments where reference = 'p8-u2-partial' $$, $$ values ('success') $$,
  'a partial refund leaves the payment (and the membership) as it was');

-- Unknown and unpaid.
select is(public.apply_payment_reversal('p8-nope', 'refund', 500000), 'unknown', 'an unknown reference is ignored');

-- Paying twice in a day is flagged for an admin.
insert into public.payments (id, space_id, user_id, reference, amount_kobo, status, paid_at, verified_at) values
  ('f8000000-0000-4000-8000-0000000000d1', 'f8000000-0000-4000-8000-0000000000a1', 'f8000000-0000-4000-8000-0000000000e3', 'p8-u3-first', 500000, 'success', '2027-03-10 09:00+00', '2027-03-10 09:00+00'),
  ('f8000000-0000-4000-8000-0000000000d2', 'f8000000-0000-4000-8000-0000000000a1', 'f8000000-0000-4000-8000-0000000000e3', 'p8-u3-second', 500000, 'pending', null, null);
update public.payments set status = 'success', paid_at = '2027-03-10 09:05+00', verified_at = '2027-03-10 09:05+00'
 where id = 'f8000000-0000-4000-8000-0000000000d2';
select is((select count(*)::int from public.audit_log where action = 'payment.possible_double' and target_id = 'f8000000-0000-4000-8000-0000000000d2'), 1,
  'a second payment within a day is flagged for an admin to refund');

-- Only the Worker.
select set_config('request.jwt.claims', json_build_object('sub', 'f8000000-0000-4000-8000-0000000000e1', 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok($$ select public.apply_payment_reversal('p8-u1-march', 'refund', 1) $$, '42501', null, 'members can''t apply reversals');
reset role;

select * from finish();
rollback;
