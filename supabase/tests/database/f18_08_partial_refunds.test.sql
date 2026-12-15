-- F18-08: refunds in parts reverse the payment once they cover it; a refund delivered again counts
-- once. Synthetic data only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(9);

select set_config('wmt.test_now', '2027-03-10 10:00+00', true) is null;
insert into auth.users (id, email) values
  ('f1808000-0000-4000-8000-0000000000e1', 'f18-08-a@example.test'),
  ('f1808000-0000-4000-8000-0000000000e2', 'f18-08-b@example.test');
insert into public.spaces (id, slug, name) values ('f1808000-0000-4000-8000-0000000000a1', 'f18-08', 'F18-08, disposable');
insert into public.memberships (space_id, user_id)
select 'f1808000-0000-4000-8000-0000000000a1', u from unnest(array['f1808000-0000-4000-8000-0000000000e1', 'f1808000-0000-4000-8000-0000000000e2']::uuid[]) u;
insert into public.member_plans (id, space_id, name, amount_kobo) values ('f1808000-0000-4000-8000-0000000000b1', 'f1808000-0000-4000-8000-0000000000a1', 'Monthly', 500000);
insert into public.subscriptions (id, space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
select ('f1808000-0000-4000-8000-0000000000f' || n)::uuid, 'f1808000-0000-4000-8000-0000000000a1', ('f1808000-0000-4000-8000-0000000000e' || n)::uuid,
       'f1808000-0000-4000-8000-0000000000b1', 'active', '2027-03-01 10:00+00', '2027-04-01 10:00+00', '2027-04-01 10:00+00'
  from generate_series(1, 2) n;
insert into public.payments (space_id, user_id, reference, amount_kobo, status, paid_at, verified_at)
select 'f1808000-0000-4000-8000-0000000000a1', ('f1808000-0000-4000-8000-0000000000e' || n)::uuid, 'f18-08-' || n, 500000, 'success', '2027-03-01 10:00+00', '2027-03-01 10:00+00'
  from generate_series(1, 2) n;

-- A: NGN 5,000 refunded as 2,500 and 2,500.
select is(public.apply_payment_reversal('f18-08-1', 'refund', 250000, 8101), 'applied', 'F18-08: the first half is applied');
select is((select status::text from public.payments where reference = 'f18-08-1'), 'success', 'F18-08: after half, the payment still stands');
select is(public.apply_payment_reversal('f18-08-1', 'refund', 250000, 8101), 'already', 'F18-08: the same half delivered again counts once (no error)');
select is(public.apply_payment_reversal('f18-08-1', 'refund', 250000, 8102), 'applied', 'F18-08: the second half is applied');
select is((select status::text from public.payments where reference = 'f18-08-1'), 'reversed', 'F18-08: two halves that cover it reverse the payment');
select is((select status::text || ' to ' || to_char(current_period_end at time zone 'UTC', 'DD Mon') from public.subscriptions where id = 'f1808000-0000-4000-8000-0000000000f1'),
  'past_due to 10 Mar', 'F18-08: and the month it paid for is taken back');
select is(public.apply_payment_reversal('f18-08-1', 'refund', 250000, 8103), 'already', 'F18-08: a third refund on a covered payment adds nothing');
select is((select sum(r.amount_kobo)::int from public.refunds r join public.payments p on p.id = r.payment_id where p.reference = 'f18-08-1'), 500000,
  'F18-08: refunds recorded never exceed the payment (NGN 5,000)');
-- B: one partial refund alone leaves the payment and the month as they were.
select public.apply_payment_reversal('f18-08-2', 'refund', 100000, 8201);
select is((select p.status::text || ', ' || s.status::text || ' to ' || to_char(s.current_period_end at time zone 'UTC', 'DD Mon')
             from public.payments p join public.subscriptions s on s.user_id = p.user_id where p.reference = 'f18-08-2'),
  'success, active to 01 Apr', 'F18-08: a single partial refund leaves the payment and the month as before');

select * from finish();
rollback;
