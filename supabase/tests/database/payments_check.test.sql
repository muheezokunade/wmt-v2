-- PAYMENTS-CHECK (#334, 22 Dec): the 1 February renewals after nothing, a pause, a refund and a deactivation, and late or
-- repeated messages from Paystack. Two calls at the same instant are in renewal_checkout_race_local.sh.
-- Synthetic data; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(44);
-- The restore test runs this on a copy of a live group too: other people's renewals mustn't be claimed first. Rolls back.
update public.subscriptions set next_charge_at = null where next_charge_at is not null;
create or replace function private.pause_fee_rule_from() returns date language sql immutable set search_path = '' as $r$ select date '2999-01-01' $r$;  -- PAUSE-FEE: made before the start date: a pause moves the fee date

create function pg_temp.sp() returns uuid language sql as $$ select '15a00000-0000-4000-8000-0000000000a1'::uuid $$;
create function pg_temp.u(n int) returns uuid language sql as $$ select ('15a00000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.at(t text) returns void language sql as $$ select set_config('wmt.test_now', t, true) $$;
create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', 'aal2')::text, true) $$;
insert into auth.users (id, email) select pg_temp.u(n), 'paycheck-' || n || '@example.test' from generate_series(0, 8) n;
update public.profiles set time_zone = 'Africa/Lagos', first_name = 'Synth' || right(id::text, 1) where id::text like '15a00000-%';
insert into public.spaces (id, slug, name, created_by) values (pg_temp.sp(), '15a-check', 'Sample Circle', pg_temp.u(0));
insert into public.space_settings (space_id) values (pg_temp.sp());
-- No free days here: with them, paying before the first check-in would renew after those (FREE-DAYS), not on 1 February.
insert into public.member_plans (id, space_id, name, amount_kobo, trial_days) values ('15a00000-0000-4000-8000-0000000000d1', pg_temp.sp(), 'Monthly', 500000, 0);

-- 0 owns it. 1 plain, 2 paused, 3 refunded, 4 deactivated, 5 removed, 6 left, 7 card refused, 8 pays by hand.
select pg_temp.at('2027-01-01 08:00+00');
insert into public.memberships (space_id, user_id, role, created_at) select pg_temp.sp(), pg_temp.u(n), (case n when 0 then 'owner' else 'member' end)::public.space_role, '2026-12-20' from generate_series(0, 8) n;

-- Everyone pays for January on 1 January through a real checkout, by a card that can be charged again.
create temp table paid (n int primary key, ref text, res text);
create function pg_temp.verified(p_ref text, p_at text, p_n int, p_id bigint) returns jsonb language sql as $$
  select jsonb_build_object('status', 'success', 'reference', p_ref, 'amount', 500000, 'currency', 'NGN', 'id', p_id, 'paid_at', p_at, 'channel', 'card',
    'customer', jsonb_build_object('customer_code', 'CUS_15a' || p_n, 'email', 'paycheck-' || p_n || '@example.test'),
    'authorization', jsonb_build_object('authorization_code', 'AUTH_15a' || p_n, 'reusable', true, 'signature', 'SIG_15a' || p_n, 'last4', '4081', 'brand', 'visa')) $$;
insert into paid select n, public.begin_membership_payment(pg_temp.sp(), pg_temp.u(n), 'paycheck-' || n || '@example.test') ->> 'reference', null from generate_series(1, 8) n;
update paid set res = public.apply_payment_success(ref, pg_temp.verified(ref, '2027-01-01T08:00:00Z', n, 15000 + n));
select is((select string_agg(distinct res, ',') from paid), 'applied', 'eight members pay on 1 January');
update public.payments set created_at = private.rules_now() where reference in (select ref from paid);   -- made on that day, not on the real one
create function pg_temp.due(n int) returns text language sql as $$
  select coalesce(to_char(next_charge_at at time zone 'Africa/Lagos', 'YYYY-MM-DD HH24:MI'), 'never') from public.subscriptions
   where space_id = pg_temp.sp() and user_id = pg_temp.u(n) order by created_at desc limit 1 $$;
select is((select string_agg(distinct pg_temp.due(n), ',') from generate_series(1, 8) n), '2027-02-01 09:00', 'and all are due on 1 February at the same hour');

-- One run of the Worker: who was charged, and with which reference.
create temp table charged (run text, n int, ref text, primary key (run, n));
create function pg_temp.run(p_run text) returns text language plpgsql as $$
begin
  insert into charged select p_run, substr(r.email, 10, 1)::int, r.reference from public.claim_renewals(50) r where r.email like 'paycheck-%';
  return coalesce((select string_agg(n::text, ' ' order by n) from charged where run = p_run), 'nobody');
end $$;

-- January: five days' pause, a full refund, time away, one removed, one gone.
select pg_temp.at('2027-01-10 09:00+00'), pg_temp.act_as(0);
select lives_ok($$ select public.admin_create_pause(pg_temp.sp(), pg_temp.u(2), '2027-01-12', '2027-01-16', true, '{}', 'Synthetic: five days away.') $$, 'an admin pauses one of them for 5 days');
select is(pg_temp.due(2), '2027-02-06 09:00', 'their renewal moves 5 days, to 6 February');
select is(public.apply_payment_reversal((select ref from paid where n = 3), 'refund', 500000, 915001), 'applied', 'another is refunded in full');
select is(public.apply_payment_reversal((select ref from paid where n = 3), 'refund', 500000, 915001), 'already', 'the refund message again changes nothing');
select is((select count(*)::int from public.refunds r join public.payments p on p.id = r.payment_id where p.user_id = pg_temp.u(3)), 1, 'one refund on record');
-- Time away needs DEACTIVATE (#723). Until it's here, those three checks are skipped, and the member is made a leaver.
create temp table away as select to_regprocedure('public.deactivate_member(uuid,uuid,text)') is not null as here;
grant select on away to public;
select case when (select here from away) then lives_ok($$ select public.deactivate_member(pg_temp.sp(), pg_temp.u(4), 'Synthetic: away for a while.') $$, 'one is deactivated on 10 January')
  else skip('DEACTIVATE (#723) isn''t here yet', 1) end;
update public.memberships set status = 'left' where not (select here from away) and space_id = pg_temp.sp() and user_id = pg_temp.u(4);
update public.memberships set status = 'removed' where space_id = pg_temp.sp() and user_id = pg_temp.u(5);
update public.memberships set status = 'left' where space_id = pg_temp.sp() and user_id = pg_temp.u(6);

-- The day before, and the day.
select pg_temp.at('2027-01-31 08:30+00');
select private.renewal_reminders();
select is((select string_agg(right(user_id::text, 1), ' ' order by user_id) from public.notifications where space_id = pg_temp.sp() and title = 'Your membership renews on Monday 1 February'),
  '1 7 8', 'the day before, only the three who''ll be charged are told');
select pg_temp.at('2027-02-01 07:59+00');
select is(pg_temp.run('early'), 'nobody', 'a minute before, nobody is charged');
-- 8 has just opened a checkout to pay by hand.
insert into paid select 18, public.begin_membership_payment(pg_temp.sp(), pg_temp.u(8), 'paycheck-8@example.test') ->> 'reference', null;
update public.payments set created_at = private.rules_now() where reference = (select ref from paid where n = 18);
select pg_temp.at('2027-02-01 08:01+00');
select is(pg_temp.run('feb'), '1 7', '1 February: only those due are charged. Not the paused, refunded, away, removed or left member, nor the one paying by hand');
select is(pg_temp.run('feb again'), 'nobody', 'the next run charges nobody twice');
select throws_ok($$ select public.begin_membership_payment(pg_temp.sp(), pg_temp.u(1), 'paycheck-1@example.test') $$, 'P0001', 'renewal_pending', 'and while the card is being charged, a checkout is refused');
select is((select count(*)::int from public.payments where space_id = pg_temp.sp() and user_id in (pg_temp.u(3), pg_temp.u(4), pg_temp.u(5), pg_temp.u(6)) and created_at > '2027-01-31'), 0,
  'no payment is even started for the four who shouldn''t be charged');
select is(public.payment_queue_age('renewals'), null, 'and nothing is left waiting in the queue');

-- 8 pays by hand: that's their February, and the card isn't charged for it.
select is(public.apply_payment_success((select ref from paid where n = 18), pg_temp.verified((select ref from paid where n = 18), '2027-02-01T08:03:00Z', 8, 15018)), 'applied', 'the one paying by hand pays');
select is(pg_temp.due(8), '2027-03-01 09:00', 'and is next due on 1 March, the same date (SAME-DATE)');

-- The success message: once, again, and again much later.
select is(public.apply_payment_success((select ref from charged where run = 'feb' and n = 1), pg_temp.verified((select ref from charged where run = 'feb' and n = 1), '2027-02-01T08:01:00Z', 1, 15101)), 'applied', 'Paystack says the renewal is paid');
select is(pg_temp.due(1), '2027-03-01 09:00', 'next due 1 March (SAME-DATE: at its own time)');
select is(public.apply_payment_success((select ref from charged where run = 'feb' and n = 1), pg_temp.verified((select ref from charged where run = 'feb' and n = 1), '2027-02-01T08:01:00Z', 1, 15101)), 'already', 'the same message again');
select pg_temp.at('2027-02-20 08:00+00');
select is(public.apply_payment_success((select ref from paid where n = 1), pg_temp.verified((select ref from paid where n = 1), '2027-01-01T08:00:00Z', 1, 15001)), 'already', 'January''s message, seven weeks late');
select lives_ok($$ select public.renewal_failed((select ref from charged where run = 'feb' and n = 1), 'late refusal') $$, 'and a refusal that arrives after the success');
select is(pg_temp.due(1) || ' ' || (select status from public.subscriptions where user_id = pg_temp.u(1)), '2027-03-01 09:00 active', 'change nothing');
select is((select count(*)::int from public.payments where user_id = pg_temp.u(1) and status = 'success'), 2, 'two payments in all: January and February');

-- A refused card is tried again on day 1 and day 3, once each; a success that turns up late counts once.
select pg_temp.at('2027-02-01 08:02+00');
select public.renewal_failed((select ref from charged where run = 'feb' and n = 7), 'Insufficient funds');
select public.renewal_failed((select ref from charged where run = 'feb' and n = 7), 'Insufficient funds');
select is((select status || ' ' || failed_attempts from public.subscriptions where user_id = pg_temp.u(7)), 'past_due 1', 'a refusal told twice counts once');
select is(pg_temp.due(7), '2027-02-02 09:00', 'the next try is a day later');
select is(pg_temp.run('retry early'), 'nobody', 'and not before');
select pg_temp.at('2027-02-02 08:01+00');
select is(pg_temp.run('retry'), '7', 'day 1: tried again');
select is(public.apply_payment_success((select ref from charged where run = 'retry'), pg_temp.verified((select ref from charged where run = 'retry'), '2027-02-02T08:01:00Z', 7, 15107)), 'applied', 'and paid');
-- verified_at is stamped by the real clock, which this test can't move, so put it on the test's.
update public.payments set verified_at = paid_at where reference = (select ref from charged where run = 'retry');
select is(pg_temp.due(7), '2027-03-01 09:00', 'for one month, from its date (SAME-DATE)');
select is(public.apply_payment_success((select ref from charged where run = 'feb' and n = 7), pg_temp.verified((select ref from charged where run = 'feb' and n = 7), '2027-02-01T08:01:00Z', 7, 15108)), 'applied', 'the first try had gone through after all');
select is((select count(*)::int from public.audit_log where space_id = pg_temp.sp() and action = 'payment.duplicate'), 1, 'it''s flagged for an admin to refund');
select is(pg_temp.due(7), '2027-03-01 09:00', 'and gives no second month');

-- The refunded member: a success for the refunded payment never brings it back.
select is(public.apply_payment_success((select ref from paid where n = 3), pg_temp.verified((select ref from paid where n = 3), '2027-01-01T08:00:00Z', 3, 15003)), 'already', 'a late success for a refunded payment');
select is((select status::text from public.payments where reference = (select ref from paid where n = 3)), 'reversed', 'leaves it refunded');

-- The paused member, on their own date.
select pg_temp.at('2027-02-05 08:01+00');
select is(pg_temp.run('feb 5'), 'nobody', '5 February: nobody');
select pg_temp.at('2027-02-06 08:01+00');
select is(pg_temp.run('feb 6'), '2', '6 February: the member who was paused, once');
select is(pg_temp.run('feb 6 again'), 'nobody', 'and not again');
select is(public.apply_payment_success((select ref from charged where run = 'feb 6'), pg_temp.verified((select ref from charged where run = 'feb 6'), '2027-02-06T08:01:00Z', 2, 15102)), 'applied', 'paid');
select is(pg_temp.due(2), '2027-03-06 09:00', 'and next due 6 March');

-- The member who was away: back on 10 February, their time away is added on and nothing is charged before then.
select pg_temp.at('2027-02-10 09:00+00'), pg_temp.act_as(0);
select case when (select here from away) then lives_ok($$ select public.reactivate_member(pg_temp.sp(), pg_temp.u(4)) $$, 'back on 10 February, after 32 days away')
  else skip('DEACTIVATE (#723) isn''t here yet', 1) end;
select case when (select here from away) then is(pg_temp.due(4), '2027-03-05 09:00', 'due 32 days after 1 February')
  else skip('DEACTIVATE (#723) isn''t here yet', 1) end;
select is(pg_temp.run('feb 10'), 'nobody', 'and nobody is charged that day');

-- In the whole of it, nobody has two live payments for one month except the one flagged.
select is((select count(*)::int from public.payments where space_id = pg_temp.sp() and status = 'success'), 12, 'twelve paid payments: eight for January less the refund, and February''s five');
select * from finish();
rollback;
