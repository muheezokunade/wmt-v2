-- F-18 payment paths, group 6: payments, refunds, chargebacks, disputes, manual payments, admin
-- refunds and early-exit charges, from the request to the rows. Members A, B and C hold paid months;
-- D is an admin, O the owner. Provider events are replaced by what the payments Worker passes on.
-- Partial refunds that add up to the whole payment are F18-08 (its own PR). Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(37);

select set_config('wmt.test_now', '2027-03-10 10:00+00', true) is null;
insert into auth.users (id, email)
select ('f1892000-0000-4000-8000-0000000000' || s)::uuid, 'f18-p2-' || s || '@example.test' from unnest(array['a1', 'b1', 'c1', 'd1', 'e1']) s;
update public.profiles set time_zone = 'UTC' where id::text like 'f1892000-%';
insert into public.spaces (id, slug, name) values ('f1892000-0000-4000-8000-000000000001', 'f18-p2', 'F18 payments 2, disposable');
insert into public.memberships (space_id, user_id, role)
select 'f1892000-0000-4000-8000-000000000001', ('f1892000-0000-4000-8000-0000000000' || s)::uuid,
       case s when 'd1' then 'admin'::public.space_role when 'e1' then 'owner'::public.space_role else 'member'::public.space_role end
  from unnest(array['a1', 'b1', 'c1', 'd1', 'e1']) s;
insert into public.member_plans (id, space_id, name, amount_kobo) values
  ('f1892000-0000-4000-8000-000000000002', 'f1892000-0000-4000-8000-000000000001', 'Monthly', 500000);
insert into public.subscriptions (id, space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
select ('f1892000-0000-4000-8000-0000000000f' || n)::uuid, 'f1892000-0000-4000-8000-000000000001', ('f1892000-0000-4000-8000-0000000000' || s)::uuid,
       'f1892000-0000-4000-8000-000000000002', 'active', '2027-03-01 10:00+00', '2027-04-01 10:00+00', '2027-04-01 10:00+00'
  from (values (1, 'a1'), (2, 'b1'), (3, 'c1')) v(n, s);
-- Each member's March: a paid invoice and its Paystack payment.
insert into public.invoices (id, space_id, user_id, subscription_id, kind, amount_kobo, currency, status, due_at, paid_at, period_start, period_end)
select ('f1892000-0000-4000-8000-0000000000c' || n)::uuid, 'f1892000-0000-4000-8000-000000000001', ('f1892000-0000-4000-8000-0000000000' || s)::uuid,
       ('f1892000-0000-4000-8000-0000000000f' || n)::uuid, 'membership', 500000, 'NGN', 'paid', '2027-03-01 10:00+00', '2027-03-01 10:00+00',
       '2027-03-01 10:00+00', '2027-04-01 10:00+00'
  from (values (1, 'a1'), (2, 'b1'), (3, 'c1')) v(n, s);
insert into public.payments (space_id, user_id, invoice_id, reference, amount_kobo, status, paid_at, verified_at, paystack_id, channel)
select 'f1892000-0000-4000-8000-000000000001', ('f1892000-0000-4000-8000-0000000000' || s)::uuid, ('f1892000-0000-4000-8000-0000000000c' || n)::uuid,
       'f18-p2-' || s || '-march', 500000, 'success', '2027-03-01 10:00+00', '2027-03-01 10:00+00', 770000 + n, 'card'
  from (values (1, 'a1'), (2, 'b1'), (3, 'c1')) v(n, s);

create function pg_temp.as_user(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'f1892000-0000-4000-8000-0000000000' || p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.pay(p_who text) returns public.payments language sql as $$
  select * from public.payments where reference = 'f18-p2-' || p_who || '-march' $$;
create function pg_temp.sub(p_n text) returns public.subscriptions language sql as $$
  select * from public.subscriptions where id = ('f1892000-0000-4000-8000-0000000000f' || p_n)::uuid $$;
create function pg_temp.audits(p_action text) returns integer language sql as $$
  select count(*)::int from public.audit_log where space_id = 'f1892000-0000-4000-8000-000000000001' and action = p_action $$;
create function pg_temp.visible_payments() returns integer language sql as $$ select count(*)::int from public.payments $$;
grant execute on all functions in schema pg_temp to authenticated;

-- ---- Authorisation
select ok(not has_function_privilege('authenticated', 'public.apply_payment_reversal(text,text,bigint,bigint)', 'execute')
      and not has_function_privilege('authenticated', 'public.record_payment_dispute(text,text)', 'execute')
      and not has_function_privilege('authenticated', 'public.reserve_admin_refund(uuid,uuid,uuid,text)', 'execute')
      and not has_function_privilege('authenticated', 'public.record_admin_refund_update(text,bigint,text)', 'execute'),
  'F18-P2 auth: refunds, chargebacks, disputes and refund requests come only through the payments Worker (service key)');
select pg_temp.as_user('a1');
select is(pg_temp.visible_payments(), 1, 'F18-P2 auth: a member sees only her own payment');
select throws_ok($$ select public.admin_mark_membership_paid('f1892000-0000-4000-8000-000000000001', 'f1892000-0000-4000-8000-0000000000a1', 'f18-cash-0001') $$,
  '42501', 'owner_required', 'F18-P2 auth: a member can''t record a manual payment');
reset role;
select pg_temp.as_user('d1');
select is(pg_temp.visible_payments(), 0, 'F18-P2 auth: an admin doesn''t see the Space''s payments (OWNER-ONLY, 800000)');
select throws_ok($$ select public.admin_mark_membership_paid('f1892000-0000-4000-8000-000000000001', 'f1892000-0000-4000-8000-0000000000a1', 'f18-cash-0001') $$,
  '42501', 'owner_required', 'F18-P2 auth: only the owner records a manual payment (not an admin)');
reset role;
select throws_ok($$ select public.reserve_admin_refund('f1892000-0000-4000-8000-000000000001', (pg_temp.pay('a1')).id, 'f1892000-0000-4000-8000-0000000000b1', 'F18 synthetic') $$,
  '42501', 'not_allowed', 'F18-P2 auth: a refund request must come from an owner or admin of the Space');

-- ---- A full refund (A's March)
select is(public.apply_payment_reversal('f18-p2-a1-march', 'refund', 500000, 6001), 'applied', 'F18-P2 refund: a processed full refund is applied');
select is((pg_temp.pay('a1')).status::text, 'reversed', 'F18-P2 refund: the payment is reversed');
select is((pg_temp.sub('1')).status::text || ' to ' || to_char((pg_temp.sub('1')).current_period_end at time zone 'UTC', 'DD Mon'),
  'past_due to 10 Mar', 'F18-P2 refund: the month is taken back from today; past due with grace to pay again');
select is(public.apply_payment_reversal('f18-p2-a1-march', 'refund', 500000, 6001), 'already', 'F18-P2 repeats: the same refund again changes nothing');
select is(public.apply_payment_reversal('f18-p2-a1-march', 'chargeback', 500000, null), 'already', 'F18-P2 repeats: a chargeback on a refunded payment changes nothing');
select is(pg_temp.audits('payment.refund'), 1, 'F18-P2 audit: one payment.refund row');

-- ---- A chargeback (B's March) and its disputes
select is(public.record_payment_dispute('f18-p2-b1-march', 'awaiting-merchant-feedback'), 'applied', 'F18-P2 dispute: a dispute is recorded');
select is((pg_temp.pay('b1')).status::text, 'success', 'F18-P2 dispute: a dispute alone changes no money');
select is(public.apply_payment_reversal('f18-p2-b1-march', 'chargeback', 500000, null), 'applied', 'F18-P2 chargeback: a lost chargeback reverses the payment');
select is((select reason || ' ' || amount_kobo from public.refunds where payment_id = (pg_temp.pay('b1')).id), 'chargeback 500000',
  'F18-P2 chargeback: recorded as a processed chargeback for the full amount');
select is(pg_temp.audits('payment.dispute') || '/' || pg_temp.audits('payment.chargeback'), '1/1', 'F18-P2 audit: the dispute and the chargeback are audited');
select is(public.record_payment_dispute('nope-not-a-reference', 'lost'), 'unknown', 'F18-P2 dispute: an unknown reference records nothing');

-- ---- An admin refund (C's March): requested, the provider's updates, then the processed event.
create temp table f18_p2_req as
  select public.reserve_admin_refund('f1892000-0000-4000-8000-000000000001', (pg_temp.pay('c1')).id, 'f1892000-0000-4000-8000-0000000000e1', 'F18 synthetic: member asked') j;
select is((select status from public.refunds where request_reference = (select j ->> 'request' from f18_p2_req)), 'pending',
  'F18-P2 admin refund: the request is reserved as pending');
select is((public.reserve_admin_refund('f1892000-0000-4000-8000-000000000001', (pg_temp.pay('c1')).id, 'f1892000-0000-4000-8000-0000000000e1', 'F18 synthetic: again') ->> 'request'),
  (select j ->> 'request' from f18_p2_req), 'F18-P2 repeats: asking again returns the same request, not a second one');
select public.record_admin_refund_update((select j ->> 'request' from f18_p2_req), 6101, 'processing');
select public.record_admin_refund_update((select j ->> 'request' from f18_p2_req), 6101, 'pending');
select is((select provider_status from public.refunds where request_reference = (select j ->> 'request' from f18_p2_req)), 'processing',
  'F18-P2 admin refund: a late "pending" doesn''t move it back from processing');
select is(public.apply_payment_reversal('f18-p2-c1-march', 'refund', 500000, 6101), 'applied', 'F18-P2 admin refund: the processed event is applied');
select is((select count(*)::int || ' ' || min(status) from public.refunds where payment_id = (pg_temp.pay('c1')).id), '1 processed',
  'F18-P2 admin refund: the processed event completes the request (one refund row, not two)');
select is(pg_temp.audits('payment.refund_requested'), 1, 'F18-P2 audit: the request is audited once, with its reason');
select throws_ok(format('select public.reserve_admin_refund(%L, %L, %L, %L)', 'f1892000-0000-4000-8000-000000000001', (pg_temp.pay('c1')).id,
  'f1892000-0000-4000-8000-0000000000e1', 'F18 synthetic: again'), '22023', 'payment_not_refundable', 'F18-P2 admin refund: a refunded payment can''t be refunded again');

-- ---- A manual payment (A pays cash after her refund)
select pg_temp.as_user('e1');
select lives_ok($$ select public.admin_mark_membership_paid('f1892000-0000-4000-8000-000000000001', 'f1892000-0000-4000-8000-0000000000a1', 'f18-cash-0001') $$,
  'F18-P2 manual: the owner records A''s cash payment with its reference');
select lives_ok($$ select public.admin_mark_membership_paid('f1892000-0000-4000-8000-000000000001', 'f1892000-0000-4000-8000-0000000000a1', 'f18-cash-0001') $$,
  'F18-P2 repeats: recording the same reference again is a no-op');
select throws_ok($$ select public.admin_mark_membership_paid('f1892000-0000-4000-8000-000000000001', 'f1892000-0000-4000-8000-0000000000b1', 'f18-cash-0001') $$,
  '22023', 'payment_reference_in_use', 'F18-P2 manual: a reference already used for someone else is refused');
reset role;
select is((select count(*)::int from public.payments where reference = 'f18-cash-0001') || ' ' || (pg_temp.sub('1')).status::text || ' to ' ||
          to_char((pg_temp.sub('1')).current_period_end at time zone 'UTC', 'DD Mon'), '1 active to 10 Apr',
  'F18-P2 manual: one payment; active for a month from today');
select is(pg_temp.audits('payment.marked_paid'), 1, 'F18-P2 audit: payment.marked_paid once, with the owner as actor');
select throws_ok(format('select public.reserve_admin_refund(%L, %L, %L, %L)', 'f1892000-0000-4000-8000-000000000001',
  (select id from public.payments where reference = 'f18-cash-0001'), 'f1892000-0000-4000-8000-0000000000e1', 'F18 synthetic'), '22023', 'payment_not_refundable',
  'F18-P2 manual: a cash payment can''t be refunded through Paystack');

-- ---- Early-exit charge, settled by an admin (collected) or the owner (waived)
-- The app shows the quote first (exit_quote is private; the member accepts the amount she was shown).
create temp table f18_p2_quote as select (private.exit_quote('f1892000-0000-4000-8000-000000000001', 'f1892000-0000-4000-8000-0000000000a1') ->> 'amount_kobo')::bigint q;
grant select on f18_p2_quote to authenticated;
select pg_temp.as_user('a1');
select public.cancel_membership('f1892000-0000-4000-8000-000000000001', (select q from f18_p2_quote));
reset role;
-- NO-EXIT-CHARGE: leaving owes nothing now. A charge from before 22 Dec can still be settled, so this exit is given one.
update public.membership_exits set amount_kobo = 5000000, voice_notes = 10 where user_id = 'f1892000-0000-4000-8000-0000000000a1';
select pg_temp.as_user('d1');
select throws_ok(format('select public.admin_settle_membership_exit(%L, %L, %L, %L)', 'f1892000-0000-4000-8000-000000000001',
  (select id from public.membership_exits where user_id = 'f1892000-0000-4000-8000-0000000000a1'), 'waived', 'F18 synthetic'), '42501', 'not_allowed',
  'F18-P2 exit: only the owner can waive an exit charge, or settle one (OWNER-ONLY, 800000)');
select pg_temp.as_user('e1');
select lives_ok(format('select public.admin_settle_membership_exit(%L, %L, %L, %L)', 'f1892000-0000-4000-8000-000000000001',
  (select id from public.membership_exits where user_id = 'f1892000-0000-4000-8000-0000000000a1'), 'collected', 'F18 synthetic cash'),
  'F18-P2 exit: the owner records the exit charge as collected');
select throws_ok(format('select public.admin_settle_membership_exit(%L, %L, %L, %L)', 'f1892000-0000-4000-8000-000000000001',
  (select id from public.membership_exits where user_id = 'f1892000-0000-4000-8000-0000000000a1'), 'collected', 'F18 synthetic cash'), '22023', 'exit_unavailable',
  'F18-P2 repeats: settling it twice is refused');
reset role;
select is((select (details ->> 'amount_kobo') from public.audit_log where action = 'membership.exit_fee_settled' and space_id = 'f1892000-0000-4000-8000-000000000001'),
  (select amount_kobo::text from public.membership_exits where user_id = 'f1892000-0000-4000-8000-0000000000a1'),
  'F18-P2 audit: the settlement is audited with the exit''s amount');

-- ---- Reconstruction
select is((select count(*)::int from public.payments p where p.space_id = 'f1892000-0000-4000-8000-000000000001'
            and (p.status = 'reversed') <> (coalesce((select sum(r.amount_kobo) from public.refunds r where r.payment_id = p.id and r.status = 'processed'), 0) >= p.amount_kobo)), 0,
  'F18-P2 reconstruction: a payment is reversed exactly when its processed refunds and chargebacks cover it');
select is((select count(*)::int from public.payments p where p.space_id = 'f1892000-0000-4000-8000-000000000001' and p.status in ('success', 'reversed')
            and not exists (select 1 from public.audit_log a where a.target_id = p.id and a.action in ('payment.succeeded', 'payment.marked_paid'))
            and p.reference not like 'f18-p2-%-march'), 0,
  'F18-P2 reconstruction: every payment made here traces to payment.succeeded or payment.marked_paid');

select * from finish();
rollback;
