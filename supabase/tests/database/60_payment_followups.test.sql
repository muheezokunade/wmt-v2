-- 6 Dec audit follow-ups: PAY-07 a member pays their own plan's price; PAY-02/04 a Popup the member
-- opened and closed holds up their card renewal for an hour, not a day.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(4);
-- The restore test runs this on a copy of a live group too: other people's renewals mustn't be claimed first. Rolls back.
update public.subscriptions set next_charge_at = null where next_charge_at is not null;

insert into auth.users (id, email) values ('f6000000-0000-4000-8000-0000000000e1', 'p6-u1@example.test');
insert into public.spaces (id, slug, name) values ('f6000000-0000-4000-8000-0000000000a1', 'p6-follow', 'Follow-ups');
insert into public.space_settings (space_id) values ('f6000000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id) values ('f6000000-0000-4000-8000-0000000000a1', 'f6000000-0000-4000-8000-0000000000e1');
insert into public.member_plans (id, space_id, name, amount_kobo, active, created_at) values
  ('f6000000-0000-4000-8000-0000000000b1', 'f6000000-0000-4000-8000-0000000000a1', 'Old price', 500000, false, '2026-01-01'),
  ('f6000000-0000-4000-8000-0000000000b2', 'f6000000-0000-4000-8000-0000000000a1', 'New price', 700000, true, '2026-02-01');
insert into public.billing_customers (id, space_id, user_id, email) values
  ('f6000000-0000-4000-8000-0000000000c1', 'f6000000-0000-4000-8000-0000000000a1', 'f6000000-0000-4000-8000-0000000000e1', 'p6-u1@example.test');
insert into public.payment_methods (id, space_id, customer_id, authorization_code, reusable, is_default, last4) values
  ('f6000000-0000-4000-8000-0000000000d1', 'f6000000-0000-4000-8000-0000000000a1', 'f6000000-0000-4000-8000-0000000000c1', 'AUTH_p6test', true, true, '4081');
-- Her trial started on the old plan.
insert into public.subscriptions (id, space_id, user_id, plan_id, payment_method_id, status, current_period_start, current_period_end, next_charge_at) values
  ('f6000000-0000-4000-8000-0000000000f1', 'f6000000-0000-4000-8000-0000000000a1', 'f6000000-0000-4000-8000-0000000000e1', 'f6000000-0000-4000-8000-0000000000b1',
   'f6000000-0000-4000-8000-0000000000d1', 'active', '2027-02-10 10:00+00', '2027-03-10 10:00+00', '2027-03-10 10:00+00');

select set_config('wmt.test_now', '2027-03-10 09:00+00', true);
select is((public.begin_membership_payment('f6000000-0000-4000-8000-0000000000a1', 'f6000000-0000-4000-8000-0000000000e1', 'p6-u1@example.test') ->> 'amount_kobo')::bigint,
  500000::bigint, 'she pays her own plan''s price, not the Space''s new one');

-- That Popup was opened at 09:00 (on the test clock) and closed. At 09:30 her renewal waits; at 10:05 it is charged.
update public.payments set created_at = '2027-03-10 09:00+00'
 where user_id = 'f6000000-0000-4000-8000-0000000000e1' and status = 'pending';
select set_config('wmt.test_now', '2027-03-10 09:30+00', true);
select is((select count(*)::int from public.claim_renewals(20) where subscription_id = 'f6000000-0000-4000-8000-0000000000f1'), 0,
  'a Popup opened half an hour ago still holds the renewal (no double charge while she may be paying)');
select set_config('wmt.test_now', '2027-03-10 10:05+00', true);
select is((select count(*)::int from public.claim_renewals(20) where subscription_id = 'f6000000-0000-4000-8000-0000000000f1'), 1,
  'an hour later the abandoned Popup no longer holds it up');
select is((select count(*)::int from public.claim_renewals(20) where subscription_id = 'f6000000-0000-4000-8000-0000000000f1'), 0,
  'and a renewal charge we started still waits a day before another');

select * from finish();
rollback;
