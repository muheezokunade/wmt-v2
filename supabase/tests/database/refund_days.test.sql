-- REFUND-DAYS (second audit, High): a full refund or chargeback takes back exactly the period that payment bought.
-- Before this it took calendar months off the end date, so a member paid to 31 January who paid February ahead and had
-- it refunded was left at 28 January: up to three days she had paid for were lost at month ends.
-- What she keeps is worked out from her retained paid invoices; payments with no recorded period use a fallback.
-- Synthetic members; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(37);

insert into public.spaces (id, slug, name) values ('5d000000-0000-4000-8000-0000000000a1', 'refund-days', 'REFUND-DAYS, disposable');
insert into public.member_plans (id, space_id, name, amount_kobo, interval_months) values
  ('5d000000-0000-4000-8000-0000000000b1', '5d000000-0000-4000-8000-0000000000a1', 'Monthly', 500000, 1),
  ('5d000000-0000-4000-8000-0000000000b3', '5d000000-0000-4000-8000-0000000000a1', '3 months', 1350000, 3);

create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.uid(p_who text) returns uuid language sql immutable as $$ select md5('refund-days-' || p_who)::uuid $$;
create function pg_temp.member(p_who text) returns void language plpgsql as $$
begin
  insert into auth.users (id, email) values (pg_temp.uid(p_who), 'rd-' || p_who || '@example.test');
  insert into public.memberships (space_id, user_id) values ('5d000000-0000-4000-8000-0000000000a1', pg_temp.uid(p_who));
end $$;
-- She pays: a checkout with its invoice (as begin_membership_payment makes them), then the verified success.
create function pg_temp.pay(p_who text, p_ref text, p_at text, p_months integer default 1, p_invoice boolean default true)
returns text language plpgsql as $$
declare
  v_plan public.member_plans;
  v_invoice uuid;
begin
  perform pg_temp.at(p_at);
  select * into v_plan from public.member_plans where space_id = '5d000000-0000-4000-8000-0000000000a1' and interval_months = p_months;
  if p_invoice then
    insert into public.invoices (space_id, user_id, kind, amount_kobo, status, due_at, plan_id)
    values (v_plan.space_id, pg_temp.uid(p_who), 'membership', v_plan.amount_kobo, 'open', p_at::timestamptz, v_plan.id) returning id into v_invoice;
  end if;
  insert into public.payments (space_id, user_id, invoice_id, reference, amount_kobo, status, plan_id, created_at)
  values (v_plan.space_id, pg_temp.uid(p_who), v_invoice, 'refund-days-' || p_ref, v_plan.amount_kobo, 'pending', v_plan.id, p_at::timestamptz);
  -- verified_at is now(); put it on the test's clock, so the next checkout isn't taken for a second open one (F18-12).
  perform public.apply_payment_success('refund-days-' || p_ref, jsonb_build_object('status', 'success', 'amount', v_plan.amount_kobo,
    'currency', 'NGN', 'channel', 'bank_transfer', 'paid_at', p_at));
  update public.payments set verified_at = p_at::timestamptz where reference = 'refund-days-' || p_ref;
  return pg_temp.period(p_who);
end $$;
create function pg_temp.back(p_ref text, p_kobo bigint default null, p_kind text default 'refund', p_id bigint default null) returns text language sql as $$
  select public.apply_payment_reversal('refund-days-' || p_ref, p_kind, p_kobo, p_id) $$;
create function pg_temp.period(p_who text) returns text language sql as $$
  select to_char(current_period_start at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' > ' || to_char(current_period_end at time zone 'UTC', 'YYYY-MM-DD HH24:MI')
         || case when next_charge_at = current_period_end then '' else ' (charge ' || coalesce(next_charge_at::text, 'none') || ')' end
         || ' ' || status
    from public.subscriptions where user_id = pg_temp.uid(p_who) and status not in ('cancelled', 'ended') $$;

-- 1. Month ends: she keeps every day of the month she paid for, and the next charge is on that day.
select pg_temp.member('feb'), pg_temp.member('leap'), pg_temp.member('apr'), pg_temp.member('aug');
select is(pg_temp.pay('feb', 'feb-1', '2026-12-31 10:00+00'), '2026-12-31 10:00 > 2027-01-31 10:00 active', 'setup: paid to 31 January 2027');
select is(pg_temp.pay('feb', 'feb-2', '2027-01-20 10:00+00'), '2027-01-31 10:00 > 2027-02-28 10:00 active', 'setup: and February ahead');
select is(pg_temp.back('feb-2'), 'applied', 'REFUND-DAYS-1: February is refunded in full');
select is(pg_temp.period('feb'), '2026-12-31 10:00 > 2027-01-31 10:00 active', 'REFUND-DAYS-2: she is still paid to 31 January, not 28');

select pg_temp.pay('leap', 'leap-1', '2027-12-31 10:00+00'), pg_temp.pay('leap', 'leap-2', '2028-01-20 10:00+00');
select is(pg_temp.period('leap'), '2028-01-31 10:00 > 2028-02-29 10:00 active', 'setup: a leap February ahead');
select pg_temp.back('leap-2');
select is(pg_temp.period('leap'), '2027-12-31 10:00 > 2028-01-31 10:00 active', 'REFUND-DAYS-3: leap year: back to 31 January 2028, not 29');

select pg_temp.pay('apr', 'apr-1', '2027-02-28 10:00+00');
update public.subscriptions set current_period_end = '2027-03-31 10:00+00', next_charge_at = '2027-03-31 10:00+00' where user_id = pg_temp.uid('apr');
update public.invoices set period_end = '2027-03-31 10:00+00' where user_id = pg_temp.uid('apr');
select is(pg_temp.pay('apr', 'apr-2', '2027-03-20 10:00+00'), '2027-03-31 10:00 > 2027-04-30 10:00 active', 'setup: April ahead');
select pg_temp.back('apr-2', p_kind => 'chargeback');
select is(pg_temp.period('apr'), '2027-02-28 10:00 > 2027-03-31 10:00 active', 'REFUND-DAYS-4: a chargeback of April leaves her at 31 March, not 30');

select pg_temp.pay('aug', 'aug-1', '2027-06-30 10:00+00');
update public.subscriptions set current_period_end = '2027-07-31 10:00+00', next_charge_at = '2027-07-31 10:00+00' where user_id = pg_temp.uid('aug');
update public.invoices set period_end = '2027-07-31 10:00+00' where user_id = pg_temp.uid('aug');
select is(pg_temp.pay('aug', 'aug-2', '2027-07-20 10:00+00'), '2027-07-31 10:00 > 2027-08-31 10:00 active', 'setup: August ahead');
select pg_temp.back('aug-2');
select is(pg_temp.period('aug'), '2027-06-30 10:00 > 2027-07-31 10:00 active', 'REFUND-DAYS-5: two 31-day months: back to 31 July');

-- 2. Partial refunds change nothing until they add up to the whole; the same event twice counts once.
select pg_temp.member('part');
select pg_temp.pay('part', 'part-1', '2026-12-31 10:00+00'), pg_temp.pay('part', 'part-2', '2027-01-20 10:00+00');
select is(pg_temp.back('part-2', 200000, 'refund', 9101), 'applied', 'REFUND-DAYS-6: N2,000 of February is refunded');
select is(pg_temp.period('part'), '2027-01-31 10:00 > 2027-02-28 10:00 active', 'REFUND-DAYS-7: a part refund keeps February');
select is(pg_temp.back('part-2', 200000, 'refund', 9101), 'already', 'REFUND-DAYS-8: the same refund delivered again is counted once');
select is(pg_temp.back('part-2', 300000, 'refund', 9102), 'applied', 'REFUND-DAYS-9: the other N3,000');
select is(pg_temp.period('part'), '2026-12-31 10:00 > 2027-01-31 10:00 active', 'REFUND-DAYS-10: now the whole of it is back, and she is paid to 31 January');
select is(pg_temp.back('part-2', 300000, 'refund', 9102), 'already', 'REFUND-DAYS-11: delivered again after that: nothing more is taken');
select is(pg_temp.back('part-2', p_kind => 'chargeback'), 'already', 'REFUND-DAYS-12: nor by a chargeback of the same payment');
select is(pg_temp.period('part'), '2026-12-31 10:00 > 2027-01-31 10:00 active', 'REFUND-DAYS-13: still paid to 31 January');

-- 3. An earlier payment is refunded while later months paid ahead are kept: they move up, one month each.
select pg_temp.member('early');
select pg_temp.pay('early', 'early-1', '2026-12-31 10:00+00'), pg_temp.pay('early', 'early-2', '2027-01-10 10:00+00'), pg_temp.pay('early', 'early-3', '2027-01-20 10:00+00');
select is(pg_temp.period('early'), '2027-02-28 10:00 > 2027-03-31 10:00 active', 'setup: three months, two of them ahead (SAME-DATE: back to the 31st)');
select pg_temp.back('early-1');
select is(pg_temp.period('early'), '2027-01-31 10:00 > 2027-02-28 10:00 active', 'REFUND-DAYS-14: the first is refunded: two paid months from 31 December end on 28 February');
select is((select string_agg(to_char(i.period_start at time zone 'UTC', 'MM-DD') || '>' || to_char(i.period_end at time zone 'UTC', 'MM-DD'), ' ' order by i.period_start)
             from public.invoices i join public.payments q on q.invoice_id = i.id where q.user_id = pg_temp.uid('early') and q.status = 'success'),
  '12-31>01-31 01-31>02-28', 'REFUND-DAYS-15: her kept invoices show where those months now sit');
select pg_temp.back('early-3');
select is(pg_temp.period('early'), '2026-12-31 10:00 > 2027-01-31 10:00 active', 'REFUND-DAYS-16: then the last one: one paid month, to 31 January');

-- A month that ended before a gap: refunding it takes nothing from the month she paid for later.
select pg_temp.member('gap');
select pg_temp.pay('gap', 'gap-1', '2026-10-05 10:00+00'), pg_temp.pay('gap', 'gap-2', '2027-01-20 10:00+00');
select pg_temp.back('gap-1', p_kind => 'chargeback');
select is(pg_temp.period('gap'), '2027-01-20 10:00 > 2027-02-20 10:00 active', 'REFUND-DAYS-17: an old month charged back after a gap leaves the later one alone');

-- Two months in a row, a gap, then a month: refunding the first moves nothing, not even the second one's invoice.
select pg_temp.member('gap2');
select pg_temp.pay('gap2', 'gap2-1', '2026-08-31 10:00+00'), pg_temp.pay('gap2', 'gap2-2', '2026-09-10 10:00+00'), pg_temp.pay('gap2', 'gap2-3', '2027-01-20 10:00+00');
select pg_temp.back('gap2-1');
select is(pg_temp.period('gap2') || ' | ' || (select string_agg(to_char(i.period_start at time zone 'UTC', 'MM-DD'), ' ' order by i.period_start)
             from public.invoices i join public.payments q on q.invoice_id = i.id where q.user_id = pg_temp.uid('gap2') and q.status = 'success'),
  '2027-01-20 10:00 > 2027-02-20 10:00 active | 09-30 01-20', 'REFUND-DAYS-28: a gap after months paid ahead: nothing moves');

-- She cancelled, then joined again: a refund of the old membership's payment takes nothing from the new one.
select pg_temp.member('again');
select pg_temp.pay('again', 'again-1', '2027-01-05 10:00+00');
update public.subscriptions set status = 'cancelled', cancelled_at = '2027-01-10 10:00+00' where user_id = pg_temp.uid('again');
select pg_temp.pay('again', 'again-2', '2027-01-20 10:00+00');
select pg_temp.back('again-1');
select is(pg_temp.period('again'), '2027-01-20 10:00 > 2027-02-20 10:00 active', 'REFUND-DAYS-29: an old, cancelled membership''s refund leaves the new one alone');

-- 4. Longer plans.
select pg_temp.member('long'), pg_temp.member('long2');
select pg_temp.pay('long', 'long-1', '2026-12-31 10:00+00');
select is(pg_temp.pay('long', 'long-2', '2027-01-20 10:00+00', 3), '2027-01-31 10:00 > 2027-04-30 10:00 active', 'setup: a month, then 3 months ahead');
select pg_temp.back('long-2');
select is(pg_temp.period('long'), '2026-12-31 10:00 > 2027-01-31 10:00 active', 'REFUND-DAYS-18: the 3 months are refunded: still paid to 31 January, not 30');
select pg_temp.pay('long2', 'long2-1', '2026-12-31 10:00+00', 3), pg_temp.pay('long2', 'long2-2', '2027-01-20 10:00+00');
select is(pg_temp.period('long2'), '2027-03-31 10:00 > 2027-04-30 10:00 active', 'setup: 3 months, then a month ahead');
select pg_temp.back('long2-2');
select is(pg_temp.period('long2'), '2026-12-31 10:00 > 2027-03-31 10:00 active', 'REFUND-DAYS-19: the month is refunded: the 3 months stand to 31 March, not 30');

-- 5. Days a pause added stay hers.
select pg_temp.member('paused');
select pg_temp.pay('paused', 'paused-1', '2026-12-31 10:00+00'), pg_temp.pay('paused', 'paused-2', '2027-01-10 10:00+00');
update public.subscriptions set current_period_end = current_period_end + interval '5 days', next_charge_at = next_charge_at + interval '5 days'
 where user_id = pg_temp.uid('paused');  -- what pause_moves_fee does for a 5-day pause
select pg_temp.back('paused-2');
select is(pg_temp.period('paused'), '2026-12-31 10:00 > 2027-02-05 10:00 active', 'REFUND-DAYS-20: 31 January plus the 5 paused days');
select pg_temp.member('paused2');
select pg_temp.pay('paused2', 'paused2-1', '2026-12-31 10:00+00');
update public.subscriptions set current_period_end = current_period_end + interval '5 days', next_charge_at = next_charge_at + interval '5 days'
 where user_id = pg_temp.uid('paused2');
select pg_temp.pay('paused2', 'paused2-2', '2027-01-10 10:00+00');
select pg_temp.back('paused2-1');
select is(pg_temp.period('paused2'), '2027-01-05 10:00 > 2027-02-05 10:00 active', 'REFUND-DAYS-21: a pause between two payments is kept when the first is refunded');

-- 6. The only payment: nothing is left, so she is past due with the usual 5 days.
select pg_temp.member('only');
select pg_temp.pay('only', 'only-1', '2027-01-31 10:00+00');
select pg_temp.at('2027-02-10 10:00+00');
select pg_temp.back('only-1');
select is(pg_temp.period('only'), '2027-01-31 10:00 > 2027-02-10 10:00 past_due', 'REFUND-DAYS-22: her only month is refunded: due now');
select is((select grace_ends_at from public.subscriptions where user_id = pg_temp.uid('only')), '2027-02-15 22:00+00'::timestamptz,
  'REFUND-DAYS-23: until 11pm on the 5th day to pay again (FEE-DEADLINE)');

-- 7. The fallback, for payments whose period was never recorded (no invoice).
select pg_temp.member('legacy'), pg_temp.member('legacy2');
select pg_temp.pay('legacy', 'legacy-1', '2026-12-31 10:00+00', 1, false), pg_temp.pay('legacy', 'legacy-2', '2027-01-20 10:00+00', 1, false);
select pg_temp.back('legacy-2');
select is((select to_char(current_period_end at time zone 'UTC', 'YYYY-MM-DD') from public.subscriptions where user_id = pg_temp.uid('legacy')), '2027-01-31',
  'REFUND-DAYS-24: no invoice: the current period''s own start says she was paid to 31 January');
select pg_temp.pay('legacy2', 'legacy2-1', '2026-12-31 10:00+00', 1, false), pg_temp.pay('legacy2', 'legacy2-2', '2027-01-20 10:00+00', 1, false);
update public.subscriptions set current_period_start = null where user_id = pg_temp.uid('legacy2');
select pg_temp.back('legacy2-2');
select is((select to_char(current_period_end at time zone 'UTC', 'YYYY-MM-DD') from public.subscriptions where user_id = pg_temp.uid('legacy2')), '2027-01-31',
  'REFUND-DAYS-25: nothing recorded at all: never more days than that month could have given');

-- 8. The audit log says what was taken and how it was worked out.
select is((select details ->> 'basis' || ' ' || (details ->> 'from')::timestamptz::date || ' > ' || (details ->> 'to')::timestamptz::date
             from public.audit_log where action = 'subscription.period_taken_back' and details ->> 'reference' = 'refund-days-feb-2'),
  'invoices 2027-02-28 > 2027-01-31', 'REFUND-DAYS-26: audited: 28 February back to 31 January, from her invoices');
select is((select details ->> 'basis' from public.audit_log where action = 'subscription.period_taken_back' and details ->> 'reference' = 'refund-days-legacy2-2'),
  'calendar', 'REFUND-DAYS-27: and the fallback says so');

select * from finish();
rollback;
