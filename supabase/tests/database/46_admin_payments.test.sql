begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(19);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000004601', 'payments-owner@example.test'),
  ('00000000-0000-0000-0000-000000004602', 'payments-admin@example.test'),
  ('00000000-0000-0000-0000-000000004603', 'payments-member@example.test');
insert into public.spaces (id, slug, name) values ('00000000-0000-0000-0000-000000004604', 'payments-test', 'Payments test');
insert into public.space_settings (space_id) values ('00000000-0000-0000-0000-000000004604');
insert into public.memberships (space_id, user_id, role) values
  ('00000000-0000-0000-0000-000000004604', '00000000-0000-0000-0000-000000004601', 'owner'),
  ('00000000-0000-0000-0000-000000004604', '00000000-0000-0000-0000-000000004602', 'admin'),
  ('00000000-0000-0000-0000-000000004604', '00000000-0000-0000-0000-000000004603', 'member');
insert into public.member_plans (id, space_id, name, amount_kobo, interval_months) values
  ('00000000-0000-0000-0000-000000004605', '00000000-0000-0000-0000-000000004604', 'Monthly', 500000, 1);
insert into public.subscriptions (id, space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at) values
  ('00000000-0000-0000-0000-000000004606', '00000000-0000-0000-0000-000000004604', '00000000-0000-0000-0000-000000004603',
   '00000000-0000-0000-0000-000000004605', 'active', '2026-12-05', '2027-01-05', '2027-01-05');
insert into public.payments (id, space_id, user_id, reference, amount_kobo, status, paystack_id, paid_at, verified_at) values
  ('00000000-0000-0000-0000-000000004607', '00000000-0000-0000-0000-000000004604', '00000000-0000-0000-0000-000000004603',
   'wmt_refund_fixture', 500000, 'success', 4607, '2026-12-05', '2026-12-05');

insert into public.membership_exits (id, space_id, user_id, subscription_id, amount_kobo, days_remaining, voice_notes, in_trial, access_until, cancelled_at)
values ('00000000-0000-0000-0000-000000004608', '00000000-0000-0000-0000-000000004604',
  '00000000-0000-0000-0000-000000004603', '00000000-0000-0000-0000-000000004606', 1000000, 2, 2, false, '2027-01-05', '2026-12-05');

select set_config('wmt.test_now', '2026-12-05T12:00:00Z', true);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000004603","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$select public.admin_payment_overview('00000000-0000-0000-0000-000000004604')$$,
  '42501', 'not_allowed', 'A member cannot see the admin payment list');
select ok(not has_function_privilege('authenticated','public.reserve_admin_refund(uuid,uuid,uuid,text)','execute'),
  'A browser cannot reserve a refund directly');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000004602","role":"authenticated"}', true);
-- OWNER-ONLY (800000): payments are the owner's.
select throws_ok($$select public.admin_payment_overview('00000000-0000-0000-0000-000000004604')$$,
  '42501', 'not_allowed', 'An admin cannot see the payment list (OWNER-ONLY)');
select throws_ok($$select public.admin_mark_membership_paid('00000000-0000-0000-0000-000000004604',
  '00000000-0000-0000-0000-000000004603', 'receipt-fixture')$$, '42501', 'owner_required', 'Ordinary admins cannot mark paid');
select throws_ok($$select public.admin_settle_membership_exit('00000000-0000-0000-0000-000000004604',
  '00000000-0000-0000-0000-000000004608', 'collected', 'exit-receipt')$$, '42501', 'not_allowed', 'Nor settle an exit (OWNER-ONLY)');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000004601","role":"authenticated"}', true);
select is(jsonb_array_length(public.admin_payment_overview('00000000-0000-0000-0000-000000004604')->'members'),
  3, 'The owner can see the membership status list');
select public.admin_settle_membership_exit('00000000-0000-0000-0000-000000004604',
  '00000000-0000-0000-0000-000000004608', 'collected', 'exit-receipt');
select is((select details->>'settlement' from public.audit_log where action = 'membership.exit_fee_settled'),
  'collected', 'Recording an early-exit collection writes the audit log');

set local role service_role;
select throws_ok($$select public.reserve_admin_refund('00000000-0000-0000-0000-000000004604',
  '00000000-0000-0000-0000-000000004607', '00000000-0000-0000-0000-000000004603', 'Duplicate payment')$$,
  '42501', 'not_allowed', 'The service RPC also checks the authenticated actor’s Space role');
select throws_ok($$select public.reserve_admin_refund('00000000-0000-0000-0000-000000004604',
  '00000000-0000-0000-0000-000000004607', '00000000-0000-0000-0000-000000004602', 'Duplicate payment')$$,
  '42501', 'not_allowed', 'An admin cannot refund (OWNER-ONLY)');
select set_config('test.admin_refund', (public.reserve_admin_refund('00000000-0000-0000-0000-000000004604',
  '00000000-0000-0000-0000-000000004607', '00000000-0000-0000-0000-000000004601', 'Duplicate payment')->>'request'), true);
select is(public.reserve_admin_refund('00000000-0000-0000-0000-000000004604', '00000000-0000-0000-0000-000000004607',
  '00000000-0000-0000-0000-000000004601', 'Duplicate payment')->>'request',
  current_setting('test.admin_refund'), 'A retry reuses the same provider reference');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000004603","role":"authenticated"}', true);
set local role authenticated;
select is((select reason from public.refunds where payment_id = '00000000-0000-0000-0000-000000004607'),
  'refund', 'The member can see the refund without reading the internal reason');
select is_empty($$select details from public.audit_log where action = 'payment.refund_requested'$$,
  'The policy keeps the refund request audit note private');
set local role service_role;
select public.record_admin_refund_update(current_setting('test.admin_refund'), 4608, 'processing');
select is(public.apply_payment_reversal('wmt_refund_fixture', 'refund', 500000, 4608), 'applied', 'Verified refund applies through PAY-08');
select is(public.apply_payment_reversal('wmt_refund_fixture', 'refund', 500000, 4608), 'already', 'Verified refund replay is harmless');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000004601","role":"authenticated"}', true);
set local role authenticated;
select is((select value->>'subscription' from jsonb_array_elements(
  public.admin_payment_overview('00000000-0000-0000-0000-000000004604')->'members') where value->>'id' = '00000000-0000-0000-0000-000000004603'),
  'past_due', 'The refund updates the member’s status');
select is((select value->>'refund' from jsonb_array_elements(public.admin_payment_overview('00000000-0000-0000-0000-000000004604')->'payments')
  where value->>'id' = '00000000-0000-0000-0000-000000004607'), 'processed', 'The reserved refund is shown as processed');
select is((select count(*) from public.audit_log where action = 'payment.refund'), 1::bigint, 'A refund writes the audit log exactly once');
select throws_ok($$select public.admin_mark_membership_paid('00000000-0000-0000-0000-000000004604',
  '00000000-0000-0000-0000-000000004603', ' ')$$, '22023', 'payment_reference_required', 'A reference is mandatory');
select public.admin_mark_membership_paid('00000000-0000-0000-0000-000000004604', '00000000-0000-0000-0000-000000004603', 'receipt-fixture');
select public.admin_mark_membership_paid('00000000-0000-0000-0000-000000004604', '00000000-0000-0000-0000-000000004603', 'receipt-fixture');
select is((select count(*) from public.audit_log where action = 'payment.marked_paid'), 1::bigint, 'The manual payment is audited once');

select * from finish();
rollback;
