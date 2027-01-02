-- MT-03: what a Space is owed and paying it out. Own rows only; rolls back. Nothing here reaches Paystack.
-- Space A: a0 owner, a1 admin, a2 payer. On the platform's staff list: f0 and f2 approve, f1 prepares. f3 is a member of the
-- WMT Space, and f4 its owner, who isn't on the list. f5 is an admin there, and isn't either.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(85);
-- The switch may be on in a restored copy. Only there is "made switched off" skipped: a fresh database has no people, and still checks it.
select set_config('wmt.live_on', (exists (select 1 from public.profiles) and enabled)::text, true) from public.platform_flags where key = 'owner_payouts';

insert into auth.users (id, email) select ('d0300000-0000-4000-8000-0000000000' || x)::uuid, 'mt03-' || x || '@example.test' from unnest(array['a0','a1','a2','f0','f1','f2','f3','f4','f5']) x;
insert into public.spaces (id, slug, name) values ('d0300000-0000-4000-8000-000000000001', 'mt03-a', 'Payouts A'), ('d0300000-0000-4000-8000-000000000002', 'mt03-b', 'Payouts B');
insert into public.memberships (space_id, user_id, role) values
  ('d0300000-0000-4000-8000-000000000001', 'd0300000-0000-4000-8000-0000000000a0', 'owner'), ('d0300000-0000-4000-8000-000000000001', 'd0300000-0000-4000-8000-0000000000a1', 'admin'), ('d0300000-0000-4000-8000-000000000001', 'd0300000-0000-4000-8000-0000000000a2', 'member'), ('d0300000-0000-4000-8000-000000000002', 'd0300000-0000-4000-8000-0000000000a2', 'member');
update public.memberships set role = 'member' where role = 'owner' and space_id = (select id from public.spaces where slug = 'wmt');
insert into public.memberships (space_id, user_id, role)
  select id, ('d0300000-0000-4000-8000-0000000000' || u)::uuid, r::public.space_role from public.spaces, (values ('f0', 'member'), ('f1', 'member'), ('f2', 'admin'), ('f3', 'member'), ('f4', 'owner'), ('f5', 'admin')) t(u, r) where slug = 'wmt';

-- Paid on 1 March: 5,000 less a 175 fee. Paid on 2 March: 5,000, of which 1,000 was refunded. On 9 March: too new on the 10th.
-- By hand, still pending, and another Space's: never owed here.
insert into public.payments (id, space_id, user_id, reference, amount_kobo, fees_kobo, status, paid_at, verified_at, recorded_manually) values
  ('d0300000-0000-4000-8000-000000000091', 'd0300000-0000-4000-8000-000000000001', 'd0300000-0000-4000-8000-0000000000a2', 'mt03-one', 500000, 17500, 'success', '2027-03-01 10:00+00', '2027-03-01 10:00+00', false),
  ('d0300000-0000-4000-8000-000000000092', 'd0300000-0000-4000-8000-000000000001', 'd0300000-0000-4000-8000-0000000000a2', 'mt03-two', 500000, 17500, 'success', '2027-03-02 10:00+00', '2027-03-02 10:00+00', false),
  ('d0300000-0000-4000-8000-000000000093', 'd0300000-0000-4000-8000-000000000001', 'd0300000-0000-4000-8000-0000000000a2', 'mt03-new', 500000, 17500, 'success', '2027-03-09 10:00+00', '2027-03-09 10:00+00', false),
  ('d0300000-0000-4000-8000-000000000094', 'd0300000-0000-4000-8000-000000000001', 'd0300000-0000-4000-8000-0000000000a2', 'mt03-hand', 500000, null, 'success', '2027-03-01 10:00+00', '2027-03-01 10:00+00', true),
  ('d0300000-0000-4000-8000-000000000095', 'd0300000-0000-4000-8000-000000000001', 'd0300000-0000-4000-8000-0000000000a2', 'mt03-open', 500000, null, 'pending', null, null, false),
  ('d0300000-0000-4000-8000-000000000096', 'd0300000-0000-4000-8000-000000000002', 'd0300000-0000-4000-8000-0000000000a2', 'mt03-other', 500000, 17500, 'success', '2027-03-01 10:00+00', '2027-03-01 10:00+00', false);
insert into public.refunds (space_id, payment_id, amount_kobo, status, processed_at) values ('d0300000-0000-4000-8000-000000000001', 'd0300000-0000-4000-8000-000000000092', 100000, 'processed', '2027-03-03 10:00+00');

create function pg_temp.act_as(p text, p_aal text default 'aal2') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'd0300000-0000-4000-8000-0000000000' || p, 'role', 'authenticated', 'aal', p_aal)::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p text) returns void language sql as $$ select set_config('wmt.test_now', p, true) $$;
create function pg_temp.owed() returns bigint language sql security definer as $$ select coalesce(sum(amount_kobo), 0)::bigint from private.payout_owed('d0300000-0000-4000-8000-000000000001', private.rules_now()) $$;
create function pg_temp.last() returns public.space_payouts language sql security definer as $$ select * from public.space_payouts where space_id = 'd0300000-0000-4000-8000-000000000001' order by prepared_at desc, (status in ('prepared','approved','sending')) desc limit 1 $$;
create function pg_temp.result(p_status text, p_amount bigint default null) returns text language sql security definer as $$
  select public.record_payout_result((pg_temp.last()).reference, p_status, coalesce(p_amount, (pg_temp.last()).amount_kobo), 'TRF_test') $$;

-- The staff list ------------------------------------------------------------------------------------------
select is((select count(*)::int from public.platform_staff), 0, 'MT-03: the staff list starts empty');
insert into public.platform_staff (user_id, role) values ('d0300000-0000-4000-8000-0000000000f0', 'approver'), ('d0300000-0000-4000-8000-0000000000f1', 'preparer'), ('d0300000-0000-4000-8000-0000000000f2', 'approver');
select is((select count(*)::int from public.audit_log where action = 'platform_staff.added' and target_id::text like 'd0300000-%'), 3, 'MT-03: adding someone is in the audit log');
select throws_ok($$ update public.platform_staff set role = 'approver' where role = 'preparer' $$, 'P0001', null, 'MT-03: a role is never quietly changed');
select pg_temp.act_as('f4');
select throws_ok($$ insert into public.platform_staff (user_id, role) values ('d0300000-0000-4000-8000-0000000000f4', 'approver') $$, '42501', null, 'MT-03: not even WMT''s owner can add themselves in the app');
select throws_ok($$ select * from public.platform_staff $$, '42501', null, 'MT-03: nor read the list');
reset role;
set local role service_role;
select throws_ok($$ insert into public.platform_staff (user_id, role) values ('d0300000-0000-4000-8000-0000000000f4', 'approver') $$, '42501', null, 'MT-03: nor can the Workers');
reset role;

-- Switched off --------------------------------------------------------------------------------------------
select pg_temp.at('2027-03-10 12:00+00');
select case when current_setting('wmt.live_on') = 'true' then skip('mt03_owner_payouts: owner_payouts has been switched on since it was made', 1) else
  is((select enabled from public.platform_flags where key = 'owner_payouts'), false, 'MT-03: ships switched off') end;
update public.platform_flags set enabled = false where key = 'owner_payouts';
select pg_temp.act_as('f1');
select throws_ok($$ select public.prepare_payout('d0300000-0000-4000-8000-000000000001') $$, 'P0001', 'payouts_off', 'MT-03: off, nothing can be prepared');
select is(public.payout_balance('d0300000-0000-4000-8000-000000000001'), null, 'MT-03: off, there is no balance');
reset role;
select throws_ok($$ select public.save_payout_account('d0300000-0000-4000-8000-000000000001', 'd0300000-0000-4000-8000-0000000000a0', 'Test Bank', 'Owner A', '1234', 'RCP_testaccount') $$, 'P0001', 'payouts_off', 'MT-03: off, no bank account is saved');
select throws_ok($$ select public.check_payout_account('d0300000-0000-4000-8000-000000000001', 'd0300000-0000-4000-8000-0000000000a0') $$, 'P0001', 'payouts_off', 'MT-03: off, the Worker is told before it asks Paystack');
update public.platform_flags set enabled = true, reason = 'MT-03 test' where key = 'owner_payouts';

-- What's owed ---------------------------------------------------------------------------------------------
select is(pg_temp.owed(), 865000::bigint, 'MT-03: 4,825 for the first and 3,825 for the second; not the new one, the one by hand or the open one');
select pg_temp.act_as('a0');
select is((public.payout_balance('d0300000-0000-4000-8000-000000000001') ->> 'owed_kobo')::bigint, 865000::bigint, 'MT-03: the owner sees what they''re owed');
select throws_ok($$ select public.payout_balance('d0300000-0000-4000-8000-000000000002') $$, '42501', 'not_allowed', 'MT-03: not another Space''s');
select pg_temp.act_as('a1');
select throws_ok($$ select public.payout_balance('d0300000-0000-4000-8000-000000000001') $$, '42501', 'not_allowed', 'MT-03: an admin of the Space doesn''t see it');
select pg_temp.act_as('a0', 'aal1');
select throws_ok($$ select public.payout_balance('d0300000-0000-4000-8000-000000000001') $$, '42501', 'not_allowed', 'MT-03: nor an owner without the second step');

-- The bank account -----------------------------------------------------------------------------------------
reset role;
select throws_ok($$ select public.save_payout_account('d0300000-0000-4000-8000-000000000001', 'd0300000-0000-4000-8000-0000000000a1', 'Test Bank', 'Not the owner', '1234', 'RCP_testaccount') $$, '42501', 'not_allowed', 'MT-03: only the Space''s owner sets the account');
select throws_ok($$ select public.check_payout_account('d0300000-0000-4000-8000-000000000001', 'd0300000-0000-4000-8000-0000000000a1') $$, '42501', 'not_allowed', 'MT-03: and nobody else can have an account looked up');
select throws_ok($$ select public.check_payout_account('d0300000-0000-4000-8000-000000000002', 'd0300000-0000-4000-8000-0000000000a0') $$, '42501', 'not_allowed', 'MT-03: nor for a Space they don''t own');
select lives_ok($$ select public.check_payout_account('d0300000-0000-4000-8000-000000000001', 'd0300000-0000-4000-8000-0000000000a0') $$, 'MT-03: the owner can');
select pg_temp.act_as('f1');
select throws_ok($$ select public.prepare_payout('d0300000-0000-4000-8000-000000000001') $$, 'P0001', 'no_account', 'MT-03: no account, no payout');
reset role;
select is(public.save_payout_account('d0300000-0000-4000-8000-000000000001', 'd0300000-0000-4000-8000-0000000000a0', 'Test Bank', 'Owner A', '1234', 'RCP_testaccount'), '2027-03-11 12:00+00'::timestamptz, 'MT-03: a new account can be paid after 24 hours');
select throws_ok($$ select public.save_payout_account('d0300000-0000-4000-8000-000000000001', 'd0300000-0000-4000-8000-0000000000a0', 'Test Bank', 'Owner A', '0123456789', 'RCP_testaccount') $$, '23514', null, 'MT-03: a full account number is refused');
select pg_temp.act_as('a0');
select is((select account_last4 from public.space_payout_accounts where space_id = 'd0300000-0000-4000-8000-000000000001'), '1234', 'MT-03: the owner sees the last four digits');
select throws_ok($$ select recipient_code from public.space_payout_accounts $$, '42501', null, 'MT-03: nobody reads Paystack''s code for it');
select throws_ok($$ update public.space_payout_accounts set account_last4 = '9999' $$, '42501', null, 'MT-03: nor changes it directly');

-- Prepare, then a second person approves ----------------------------------------------------------------------
select throws_ok($$ select public.prepare_payout('d0300000-0000-4000-8000-000000000001') $$, '42501', 'not_allowed', 'MT-03: an owner can''t prepare their own');
select pg_temp.act_as('f3');
select throws_ok($$ select public.prepare_payout('d0300000-0000-4000-8000-000000000001') $$, '42501', 'not_allowed', 'MT-03: nor can a WMT member');
select pg_temp.act_as('f5');
select throws_ok($$ select public.prepare_payout('d0300000-0000-4000-8000-000000000001') $$, '42501', 'not_allowed', 'MT-03: nor a WMT admin who isn''t on the list');
select throws_ok($$ select public.payout_balance('d0300000-0000-4000-8000-000000000001') $$, '42501', 'not_allowed', 'MT-03: who can''t see what''s owed');
select is((select count(*)::int from public.space_payout_accounts), 0, 'MT-03: nor a bank account');
select pg_temp.act_as('f4');
select throws_ok($$ select public.prepare_payout('d0300000-0000-4000-8000-000000000001') $$, '42501', 'not_allowed', 'MT-03: nor WMT''s owner, unless on the list');
select pg_temp.act_as('f1', 'aal1');
select throws_ok($$ select public.prepare_payout('d0300000-0000-4000-8000-000000000001') $$, '42501', 'not_allowed', 'MT-03: staff need the second step');
-- f2 is WMT staff and owns the Space being paid too.
reset role;
update public.memberships set role = 'admin' where space_id = 'd0300000-0000-4000-8000-000000000001' and user_id = 'd0300000-0000-4000-8000-0000000000a0';
insert into public.memberships (space_id, user_id, role) values ('d0300000-0000-4000-8000-000000000001', 'd0300000-0000-4000-8000-0000000000f2', 'owner');
select pg_temp.act_as('f2');
select throws_ok($$ select public.prepare_payout('d0300000-0000-4000-8000-000000000001') $$, 'P0001', 'own_payout', 'MT-03: staff who own the Space can''t prepare its payout');
select pg_temp.act_as('f1');
select throws_ok($$ select public.prepare_payout((select id from public.spaces where slug = 'wmt')) $$, 'P0001', 'own_space', 'MT-03: WMT''s own money isn''t paid out');
select lives_ok($$ select public.prepare_payout('d0300000-0000-4000-8000-000000000001') $$, 'MT-03: a preparer prepares it');
select is((pg_temp.last()).amount_kobo, 865000::bigint, 'MT-03: for what''s owed');
select is(pg_temp.owed(), 0::bigint, 'MT-03: which is then spoken for');
select throws_ok($$ select public.prepare_payout('d0300000-0000-4000-8000-000000000001') $$, 'P0001', 'payout_open', 'MT-03: one at a time');
select throws_ok($$ select public.decide_payout((pg_temp.last()).id, true) $$, '42501', 'not_allowed', 'MT-03: a preparer can''t approve');
select pg_temp.act_as('f5');
select throws_ok($$ select public.decide_payout((pg_temp.last()).id, true) $$, '42501', 'not_allowed', 'MT-03: nor a WMT admin who isn''t on the list');
select throws_ok($$ select public.decide_payout((pg_temp.last()).id, false) $$, '42501', 'not_allowed', 'MT-03: who can''t cancel one either');
select pg_temp.act_as('f0', 'aal1');
select throws_ok($$ select public.decide_payout((pg_temp.last()).id, true) $$, '42501', 'not_allowed', 'MT-03: an approver needs the second step');
select pg_temp.act_as('f2');
select throws_ok($$ select public.decide_payout((pg_temp.last()).id, true) $$, 'P0001', 'own_payout', 'MT-03: nor can they be its second person');
reset role;
delete from public.memberships where space_id = 'd0300000-0000-4000-8000-000000000001' and user_id = 'd0300000-0000-4000-8000-0000000000f2';
update public.memberships set role = 'owner' where space_id = 'd0300000-0000-4000-8000-000000000001' and user_id = 'd0300000-0000-4000-8000-0000000000a0';
select throws_ok($$ select public.check_payout_account('d0300000-0000-4000-8000-000000000001', 'd0300000-0000-4000-8000-0000000000a0') $$, 'P0001', 'payout_open', 'MT-03: an open payout stops a new account before Paystack is asked');
select throws_ok($$ select public.claim_payout((pg_temp.last()).id, 'd0300000-0000-4000-8000-0000000000f0') $$, 'P0001', 'payout_not_approved', 'MT-03: unapproved, it can''t be sent');
select throws_ok($$ select public.save_payout_account('d0300000-0000-4000-8000-000000000001', 'd0300000-0000-4000-8000-0000000000a0', 'Other Bank', 'Owner A', '5678', 'RCP_otheraccount') $$, 'P0001', 'payout_open', 'MT-03: the account can''t change under an open payout');
select pg_temp.act_as('f0');
select lives_ok($$ select public.decide_payout((pg_temp.last()).id, true) $$, 'MT-03: a second person approves');
reset role;

-- Sending ---------------------------------------------------------------------------------------------------
select throws_ok($$ select public.claim_payout((pg_temp.last()).id, 'd0300000-0000-4000-8000-0000000000a0') $$, '42501', 'not_allowed', 'MT-03: the Space''s owner can''t send it');
select throws_ok($$ select public.claim_payout((pg_temp.last()).id, 'd0300000-0000-4000-8000-0000000000f1') $$, '42501', 'not_allowed', 'MT-03: nor a preparer');
select throws_ok($$ select public.claim_payout((pg_temp.last()).id, 'd0300000-0000-4000-8000-0000000000f5') $$, '42501', 'not_allowed', 'MT-03: nor a WMT admin');
select throws_ok($$ select public.claim_payout((pg_temp.last()).id, 'd0300000-0000-4000-8000-0000000000f0') $$, 'P0001', 'account_too_new', 'MT-03: not within 24 hours of a new account');
select pg_temp.at('2027-03-11 13:00+00');
select is(public.claim_payout((pg_temp.last()).id, 'd0300000-0000-4000-8000-0000000000f0') - 'reference', '{"amount_kobo":865000,"currency":"NGN","recipient":"RCP_testaccount","again":false}'::jsonb, 'MT-03: after that, the Worker gets what to send');
select is(public.claim_payout((pg_temp.last()).id, 'd0300000-0000-4000-8000-0000000000f2') ->> 'again', 'true', 'MT-03: asked again, it''s told a transfer may already exist');
select pg_temp.act_as('f0');
select throws_ok($$ select public.decide_payout((pg_temp.last()).id, false) $$, 'P0001', 'payout_already_sent', 'MT-03: too late to cancel');
reset role;
select is(pg_temp.result('pending'), 'waiting', 'MT-03: pending changes nothing');
select is(pg_temp.result('success', 1), 'amount_mismatch', 'MT-03: nor does another amount');
select is(public.record_payout_result('wmt_pay_' || repeat('0', 32), 'success', 1, null), 'unknown', 'MT-03: nor a transfer that isn''t ours');
select is(pg_temp.result('success'), 'applied', 'MT-03: sent');
select is((pg_temp.last()).status, 'paid', 'MT-03: and marked as paid');
select is(pg_temp.result('success'), 'already', 'MT-03: told twice is fine');
select is(pg_temp.result('failed'), 'unexpected', 'MT-03: a "failed" after it was paid is written down, not acted on');

-- A refund after it was paid out comes off the next one ---------------------------------------------------------
insert into public.refunds (space_id, payment_id, amount_kobo, status, processed_at) values ('d0300000-0000-4000-8000-000000000001', 'd0300000-0000-4000-8000-000000000091', 200000, 'processed', '2027-03-11 14:00+00');
select is(pg_temp.owed(), -200000::bigint, 'MT-03: a later refund is owed back');
select pg_temp.act_as('f1');
select throws_ok($$ select public.prepare_payout('d0300000-0000-4000-8000-000000000001') $$, 'P0001', 'nothing_owed', 'MT-03: so nothing is paid out yet');
select pg_temp.at('2027-03-17 12:00+00');
select lives_ok($$ select public.prepare_payout('d0300000-0000-4000-8000-000000000001') $$, 'MT-03: once the third payment is a week old');
select is((pg_temp.last()).amount_kobo, 282500::bigint, 'MT-03: 4,825 less the 2,000 refunded');
reset role;
-- And a refund between preparing and approving.
insert into public.refunds (space_id, payment_id, amount_kobo, status, processed_at) values ('d0300000-0000-4000-8000-000000000001', 'd0300000-0000-4000-8000-000000000093', 50000, 'processed', '2027-03-17 13:00+00');
select pg_temp.act_as('f0');
select throws_ok($$ select public.decide_payout((pg_temp.last()).id, true) $$, 'P0001', 'payout_changed', 'MT-03: a refund since then means preparing it again');
select lives_ok($$ select public.decide_payout((pg_temp.last()).id, false, 'A refund came in') $$, 'MT-03: it''s cancelled');
select is(pg_temp.owed(), 232500::bigint, 'MT-03: and what it covered is owed again, less that refund');

-- A failed transfer, then one that's paid and reversed ------------------------------------------------------------
select public.prepare_payout('d0300000-0000-4000-8000-000000000001');
select throws_ok($$ select public.decide_payout((select id from public.space_payouts where space_id = 'd0300000-0000-4000-8000-000000000001' and status = 'prepared'), true) $$, 'P0001', 'needs_second_person', 'MT-03: an approver who prepared it can''t approve it');
select pg_temp.act_as('f2');
select public.decide_payout((select id from public.space_payouts where space_id = 'd0300000-0000-4000-8000-000000000001' and status = 'prepared'), true);
reset role;
select public.claim_payout((select id from public.space_payouts where space_id = 'd0300000-0000-4000-8000-000000000001' and status = 'approved'), 'd0300000-0000-4000-8000-0000000000f2');
create function pg_temp.by_status(p text) returns text language sql security definer as $$ select reference from public.space_payouts where space_id = 'd0300000-0000-4000-8000-000000000001' and status = p $$;
select is(public.record_payout_result(pg_temp.by_status('sending'), 'failed', 232500, 'TRF_2', 'Could not reach the bank'), 'applied', 'MT-03: the bank refuses it');
select is(pg_temp.owed(), 232500::bigint, 'MT-03: so it''s still owed');
select is(public.record_payout_result(pg_temp.by_status('failed'), 'success', 232500, 'TRF_2'), 'unexpected', 'MT-03: a late "success" for it isn''t believed');
select is((select count(*)::int from public.audit_log where space_id = 'd0300000-0000-4000-8000-000000000001' and action = 'payout.unexpected'), 2, 'MT-03: it''s in the audit log for a person to look at');
select is(public.record_payout_result(pg_temp.by_status('paid'), 'reversed', 865000, 'TRF_test'), 'applied', 'MT-03: a paid one can be reversed by the bank');
select is(pg_temp.owed(), 1097500::bigint, 'MT-03: and everything it covered is owed again');

-- A chargeback on a paid-out payment is taken back in full; what the records show -----------------------------------
update public.payments set status = 'reversed' where id = 'd0300000-0000-4000-8000-000000000092';
select is(pg_temp.owed(), 715000::bigint, 'MT-03: a payment charged back is no longer owed');
select ok(not exists (select 1 from public.space_payouts o where o.amount_kobo <> (select sum(i.amount_kobo) from public.space_payout_items i where i.payout_id = o.id) and o.space_id = 'd0300000-0000-4000-8000-000000000001'), 'MT-03: every payout is the sum of what it covers');
select is((select string_agg(distinct action collate "C", ',' order by action collate "C") from public.audit_log where space_id = 'd0300000-0000-4000-8000-000000000001' and action like 'payout%'),
  'payout.approved,payout.cancelled,payout.failed,payout.paid,payout.prepared,payout.reversed,payout.sending,payout.unexpected,payout_account.saved', 'MT-03: every step is in the audit log');
select pg_temp.act_as('a0');
select is((select count(*)::int from public.space_payouts), 3, 'MT-03: the owner sees their payouts');
select pg_temp.act_as('a1');
select is((select count(*)::int from public.space_payouts) + (select count(*)::int from public.space_payout_items) + (select count(*)::int from public.space_payout_accounts where space_id = 'd0300000-0000-4000-8000-000000000001'), 0, 'MT-03: their admin doesn''t');
reset role;
delete from public.platform_flags where key = 'owner_payouts';
select is(private.payouts_on(), false, 'MT-03: no switch at all means off');
select ok(not has_function_privilege('authenticated', 'public.check_payout_account(uuid,uuid)', 'execute') and not has_function_privilege('anon', 'public.check_payout_account(uuid,uuid)', 'execute'), 'MT-03: and nor does anyone signed in ask that check');
select ok(not has_function_privilege('authenticated', 'public.save_payout_account(uuid,uuid,text,text,text,text)', 'execute')
      and not has_function_privilege('authenticated', 'public.claim_payout(uuid,uuid)', 'execute')
      and not has_function_privilege('authenticated', 'public.record_payout_result(text,text,bigint,text,text)', 'execute')
      and not has_function_privilege('anon', 'public.prepare_payout(uuid)', 'execute'), 'MT-03: the Worker''s functions are the Worker''s only');
select throws_ok($$ delete from public.spaces where id = 'd0300000-0000-4000-8000-000000000001' $$, '23503', null, 'MT-03: a Space with payouts can''t be deleted');

select * from finish();
rollback;
