-- PLANS-01: 3, 6 and 12-month plans beside the monthly one (Muheez, 18 Dec). Switched off by default; the owner sets
-- the prices; the first payment after the trial chooses; a longer plan starts at the next payment; each payment gives
-- (and a chargeback takes back) the months it was for; leaving early is never refunded, and a longer plan owes no
-- early-exit charge (option B). Synthetic data; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(54);
-- The restore test runs this on a copy of a live group too, where the switch may be on. Only then is "made switched off" skipped: a fresh database still
-- checks it, because it has no people. Rolls back.
select set_config('wmt.live_on', (exists (select 1 from public.profiles) and enabled)::text, true) from public.platform_flags where key = 'long_plans';
-- On that copy other people's renewals mustn't be claimed first either.
update public.subscriptions set next_charge_at = null where next_charge_at is not null;

select set_config('wmt.test_now', now()::text, true) is null;
insert into auth.users (id, email) values
  ('91a00000-0000-4000-8000-0000000000a1', 'plans-a@example.test'), ('91a00000-0000-4000-8000-0000000000b1', 'plans-b@example.test'),
  ('91a00000-0000-4000-8000-0000000000c1', 'plans-c@example.test'), ('91a00000-0000-4000-8000-0000000000d1', 'plans-d@example.test'),
  ('91a00000-0000-4000-8000-0000000000e1', 'plans-e@example.test'), ('91a00000-0000-4000-8000-0000000000f1', 'plans-owner@example.test');
update public.profiles set time_zone = 'UTC', first_name = 'Owner' where id::text like '91a00000-%';
insert into public.spaces (id, slug, name) values ('91a00000-0000-4000-8000-000000000001', 'plans-01', 'PLANS-01, disposable');
insert into public.memberships (space_id, user_id, role)
select '91a00000-0000-4000-8000-000000000001', u::uuid, (case when u like '%f1' then 'owner' else 'member' end)::public.space_role
  from unnest(array['91a00000-0000-4000-8000-0000000000a1', '91a00000-0000-4000-8000-0000000000b1', '91a00000-0000-4000-8000-0000000000c1',
                    '91a00000-0000-4000-8000-0000000000d1', '91a00000-0000-4000-8000-0000000000e1', '91a00000-0000-4000-8000-0000000000f1']) u;
insert into public.member_plans (id, space_id, name, amount_kobo, trial_days)
values ('91a00000-0000-4000-8000-000000000002', '91a00000-0000-4000-8000-000000000001', 'Monthly', 500000, 10);

create function pg_temp.as_user(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.plan_of(p_months int) returns uuid language sql as $$
  select id from public.member_plans where space_id = '91a00000-0000-4000-8000-000000000001' and offered and interval_months = p_months $$;
create function pg_temp.paid(p_ref text, p_amount bigint, p_at timestamptz) returns text language sql as $$
  select public.apply_payment_success(p_ref, jsonb_build_object('status', 'success', 'amount', p_amount, 'currency', 'NGN',
    'id', (extract(epoch from clock_timestamp()) * 1000000)::bigint % 1000000000, 'paid_at', p_at::text, 'channel', 'card')) $$;
create temp table plans_t (k text primary key, v jsonb);
grant all on plans_t to authenticated;
grant execute on all functions in schema pg_temp to authenticated;

-- Switched off ---------------------------------------------------------------------------------------------------
select case when current_setting('wmt.live_on') = 'true' then skip('plans01_long_plans: long_plans has been switched on since it was made', 1) else
  is((select enabled from public.platform_flags where key = 'long_plans'), false, 'PLANS-01: the flag starts off') end;
update public.platform_flags set enabled = false where key = 'long_plans';
select is((select string_agg(interval_months || ':' || amount_kobo, ',' order by interval_months) from public.member_plans p
            join public.spaces s on s.id = p.space_id where s.slug = 'wmt' and p.offered), '3:1350000,6:2600000,12:5000000',
  'PLANS-01: WMT''s 3, 6 and 12-month prices are ready (N13,500, N26,000, N50,000)');
select is((select count(*)::int from public.member_plans p join public.spaces s on s.id = p.space_id where s.slug = 'wmt' and p.active), 1,
  'PLANS-01: WMT still has one active plan, the monthly one');

-- The owner sets the prices (allowed while off, so it's ready).
select pg_temp.as_user('91a00000-0000-4000-8000-0000000000a1');
select throws_ok($$ select public.save_member_plans('91a00000-0000-4000-8000-000000000001', '[{"months": 3, "amount_kobo": 1350000}]') $$,
  '42501', 'owner_required', 'PLANS-01: a member can''t set prices');
reset role;
select pg_temp.as_user('91a00000-0000-4000-8000-0000000000f1');
select throws_ok($$ select public.save_member_plans('91a00000-0000-4000-8000-000000000001', '[{"months": 3, "amount_kobo": 1600000}]') $$,
  '22023', 'bad_price', 'PLANS-01: a longer plan can''t cost more than paying monthly');
select throws_ok($$ select public.save_member_plans('91a00000-0000-4000-8000-000000000001', '[{"months": 2, "amount_kobo": 900000}]') $$,
  '22023', 'bad_plans', 'PLANS-01: only 3, 6 and 12 months');
select lives_ok($$ select public.save_member_plans('91a00000-0000-4000-8000-000000000001',
  '[{"months": 3, "amount_kobo": 1350000}, {"months": 6, "amount_kobo": 2600000}, {"months": 12, "amount_kobo": 5000000}]') $$,
  'PLANS-01: the owner sets the 3, 6 and 12-month prices');
select is((select count(*)::int from public.member_plan_history('91a00000-0000-4000-8000-000000000001')), 3,
  'PLANS-01: each change is in the owner''s history');
reset role;
select is((select count(*)::int from public.audit_log where action = 'member_plan.saved' and space_id = '91a00000-0000-4000-8000-000000000001'), 3,
  'PLANS-01: and in the audit log');

-- A is in her trial. Off, she can't choose a plan.
insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at)
values ('91a00000-0000-4000-8000-000000000001', '91a00000-0000-4000-8000-0000000000a1', '91a00000-0000-4000-8000-000000000002', 'trialing',
        now() + interval '2 days');
select throws_ok($$ select public.begin_membership_payment('91a00000-0000-4000-8000-000000000001', '91a00000-0000-4000-8000-0000000000a1',
  'plans-a@example.test', pg_temp.plan_of(12)) $$, 'P0001', 'plans_off', 'PLANS-01: switched off, nobody can pay for a longer plan');
select pg_temp.as_user('91a00000-0000-4000-8000-0000000000a1');
select is((public.membership_plans('91a00000-0000-4000-8000-000000000001') ->> 'on')::boolean, false, 'PLANS-01: the app is told it''s off');
reset role;

-- Switched on --------------------------------------------------------------------------------------------------------
update public.platform_flags set enabled = true where key = 'long_plans';
select pg_temp.as_user('91a00000-0000-4000-8000-0000000000a1');
select is((select string_agg((x ->> 'months') || ':' || (x ->> 'amount_kobo'), ',') from jsonb_array_elements(
            public.membership_plans('91a00000-0000-4000-8000-000000000001') -> 'plans') x), '1:500000,3:1350000,6:2600000,12:5000000',
  'PLANS-01: on, a member sees monthly and the three longer plans');
select is((public.membership_plans('91a00000-0000-4000-8000-000000000001') ->> 'first_payment')::boolean, true,
  'PLANS-01: in her trial, her first payment is still to come');
reset role;

-- A's first payment, two days before the trial ends: 12 months.
insert into plans_t values ('a', public.begin_membership_payment('91a00000-0000-4000-8000-000000000001', '91a00000-0000-4000-8000-0000000000a1',
  'plans-a@example.test', pg_temp.plan_of(12)));
select is((select (v ->> 'amount_kobo')::bigint from plans_t where k = 'a'), 5000000::bigint, 'PLANS-01: the 12-month plan costs N50,000');
select is((select plan_id from public.payments where reference = (select v ->> 'reference' from plans_t where k = 'a')), pg_temp.plan_of(12),
  'PLANS-01: the payment records its plan');
select throws_ok($$ select public.begin_membership_payment('91a00000-0000-4000-8000-000000000001', '91a00000-0000-4000-8000-0000000000a1',
  'plans-a@example.test', '91a00000-0000-4000-8000-0000000000ff') $$, '22023', 'bad_plan', 'PLANS-01: a plan that isn''t this Space''s is refused');
select is(pg_temp.paid((select v ->> 'reference' from plans_t where k = 'a'), 5000000, now()), 'applied', 'PLANS-01: Paystack confirms it');
select is((select current_period_end from public.subscriptions where user_id = '91a00000-0000-4000-8000-0000000000a1'), now() + interval '2 days' + interval '12 months',
  'PLANS-01: 12 months paid, from the end of her free days');
select is((select plan_id from public.subscriptions where user_id = '91a00000-0000-4000-8000-0000000000a1'), pg_temp.plan_of(12),
  'PLANS-01: and she is on the 12-month plan');
select is((select period_end - period_start from public.invoices where id = (select invoice_id from public.payments
            where reference = (select v ->> 'reference' from plans_t where k = 'a'))), now() + interval '12 months' - now(),
  'PLANS-01: her invoice says which 12 months');
select throws_ok($$ select public.begin_membership_payment('91a00000-0000-4000-8000-000000000001', '91a00000-0000-4000-8000-0000000000a1',
  'plans-a@example.test', '91a00000-0000-4000-8000-000000000002') $$, 'P0001', 'plan_change_at_renewal',
  'PLANS-01: once paid, choosing a plan at checkout is refused');

-- Leaving early (Muheez, option B): on a longer plan, no early-exit charge; access to the end; nothing refunded.
select is((select (q ->> 'amount_kobo')::bigint || '/' || (q ->> 'voice_notes') from (select private.exit_quote('91a00000-0000-4000-8000-000000000001',
            '91a00000-0000-4000-8000-0000000000a1') q) x), '0/0', 'PLANS-01: cancelling a 12-month plan owes N0 and no voice notes');
select pg_temp.as_user('91a00000-0000-4000-8000-0000000000a1');
select lives_ok($$ select public.cancel_membership('91a00000-0000-4000-8000-000000000001', 0) $$, 'PLANS-01: she cancels, owing nothing');
reset role;
select is((select status::text || '/' || (current_period_end = now() + interval '2 days' + interval '12 months')::text from public.subscriptions
            where user_id = '91a00000-0000-4000-8000-0000000000a1'), 'cancelled/true', 'PLANS-01: and keeps access to the end of her 12 months');
select is((select amount_kobo || '/' || (access_until = now() + interval '2 days' + interval '12 months')::text from public.membership_exits
            where user_id = '91a00000-0000-4000-8000-0000000000a1'), '0/true', 'PLANS-01: her exit is recorded with nothing owed');
select is((select count(*)::int from public.refunds r join public.payments p on p.id = r.payment_id
            where p.user_id = '91a00000-0000-4000-8000-0000000000a1'), 0, 'PLANS-01: and nothing is refunded');
-- NO-EXIT-CHARGE: C, monthly with 10 days left, owes nothing either.
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
values ('91a00000-0000-4000-8000-000000000001', '91a00000-0000-4000-8000-0000000000c1', '91a00000-0000-4000-8000-000000000002', 'active',
        now() - interval '20 days', now() + interval '10 days', now() + interval '10 days');
select is((select (q ->> 'amount_kobo')::bigint from (select private.exit_quote('91a00000-0000-4000-8000-000000000001',
            '91a00000-0000-4000-8000-0000000000c1') q) x), 0::bigint, 'NO-EXIT-CHARGE: monthly owes nothing either');

-- A new 12-month price is for new payments only: A keeps hers.
select pg_temp.as_user('91a00000-0000-4000-8000-0000000000f1');
select lives_ok($$ select public.save_member_plans('91a00000-0000-4000-8000-000000000001', '[{"months": 12, "amount_kobo": 4800000}]') $$,
  'PLANS-01: the owner lowers the 12-month price');
reset role;
select is((select p.amount_kobo from public.subscriptions x join public.member_plans p on p.id = x.plan_id
            where x.user_id = '91a00000-0000-4000-8000-0000000000a1'), 5000000::bigint, 'PLANS-01: A stays on the price she chose');

-- B pays monthly by card and moves to 6 months: nothing changes until her next charge.
insert into public.billing_customers (id, space_id, user_id, email)
values ('91a00000-0000-4000-8000-0000000000b2', '91a00000-0000-4000-8000-000000000001', '91a00000-0000-4000-8000-0000000000b1', 'plans-b@example.test');
insert into public.payment_methods (id, space_id, customer_id, authorization_code, channel, reusable, is_default)
values ('91a00000-0000-4000-8000-0000000000b3', '91a00000-0000-4000-8000-000000000001', '91a00000-0000-4000-8000-0000000000b2',
        'AUTH_plans01_b', 'card', true, true);
insert into public.subscriptions (space_id, user_id, plan_id, status, payment_method_id, current_period_start, current_period_end, next_charge_at)
values ('91a00000-0000-4000-8000-000000000001', '91a00000-0000-4000-8000-0000000000b1', '91a00000-0000-4000-8000-000000000002', 'active',
        '91a00000-0000-4000-8000-0000000000b3', now() - interval '26 days', now() + interval '4 days', now() + interval '4 days');
select pg_temp.as_user('91a00000-0000-4000-8000-0000000000b1');
select throws_ok($$ select public.choose_next_plan('91a00000-0000-4000-8000-000000000001', '91a00000-0000-4000-8000-000000000002') $$,
  'P0001', 'not_longer', 'PLANS-01: only a longer plan');
select lives_ok($$ select public.choose_next_plan('91a00000-0000-4000-8000-000000000001', pg_temp.plan_of(6)) $$, 'PLANS-01: B moves to 6 months');
reset role;
select is((select plan_id::text || '/' || next_plan_id::text from public.subscriptions where user_id = '91a00000-0000-4000-8000-0000000000b1'),
  '91a00000-0000-4000-8000-000000000002/' || pg_temp.plan_of(6), 'PLANS-01: she stays monthly until then, nothing charged now');
select is((select count(*)::int from public.payments where user_id = '91a00000-0000-4000-8000-0000000000b1'), 0, 'PLANS-01: no payment was taken');
select set_config('wmt.test_now', (now() + interval '4 days 1 hour')::text, true) is null;
insert into plans_t select 'b', to_jsonb(r) from public.claim_renewals(50) r where r.email = 'plans-b@example.test';
select is((select (v ->> 'amount_kobo')::bigint from plans_t where k = 'b'), 2600000::bigint, 'PLANS-01: her next card renewal charges the 6-month price');
select is(pg_temp.paid((select v ->> 'reference' from plans_t where k = 'b'), 2600000, now() + interval '4 days 1 hour'), 'applied',
  'PLANS-01: and is paid');
select is((select current_period_end from public.subscriptions where user_id = '91a00000-0000-4000-8000-0000000000b1'),
  now() + interval '4 days' + interval '6 months', 'PLANS-01: six months more, from the date it was due (SAME-DATE)');
select is((select coalesce(next_plan_id::text, 'none') from public.subscriptions where user_id = '91a00000-0000-4000-8000-0000000000b1'), 'none',
  'PLANS-01: she is on 6 months now');
-- A chargeback on that payment takes back its 6 months.
select is(public.apply_payment_reversal((select v ->> 'reference' from plans_t where k = 'b'), 'chargeback', 2600000), 'applied',
  'PLANS-01: a chargeback on the 6-month payment');
select is((select current_period_end from public.subscriptions where user_id = '91a00000-0000-4000-8000-0000000000b1'), now() + interval '4 days 1 hour',
  'PLANS-01: takes its 6 months back (never before now)');
select is((select (plan_id = '91a00000-0000-4000-8000-000000000002')::text || '/' || coalesce(payment_method_id::text, 'no card')
             from public.subscriptions where user_id = '91a00000-0000-4000-8000-0000000000b1'), 'true/no card',
  'PLANS-01: she is back on monthly, and her card isn''t used again by itself (Reviewer, decision 5)');
select is((select count(*)::int from public.claim_renewals(50) r where r.email = 'plans-b@example.test'), 0,
  'PLANS-01: so no renewal charges her card: she gets the renew link, at the monthly price');

-- D pays by transfer: the renew link charges the next plan too.
insert into public.subscriptions (space_id, user_id, plan_id, next_plan_id, status, current_period_start, current_period_end, next_charge_at)
values ('91a00000-0000-4000-8000-000000000001', '91a00000-0000-4000-8000-0000000000d1', '91a00000-0000-4000-8000-000000000002',
        pg_temp.plan_of(3), 'active', now() - interval '25 days', now() + interval '5 days', now() + interval '5 days');
select is((public.begin_membership_payment('91a00000-0000-4000-8000-000000000001', '91a00000-0000-4000-8000-0000000000d1',
  'plans-d@example.test') ->> 'amount_kobo')::bigint, 1350000::bigint, 'PLANS-01: a transfer for the next period pays the 3-month price');

-- E: an owner records her transfer for the next period, on the 12-month plan she moved to.
insert into public.subscriptions (space_id, user_id, plan_id, next_plan_id, status, current_period_start, current_period_end, next_charge_at)
values ('91a00000-0000-4000-8000-000000000001', '91a00000-0000-4000-8000-0000000000e1', '91a00000-0000-4000-8000-000000000002',
        pg_temp.plan_of(12), 'active', now() - interval '28 days', now() + interval '2 days', now() + interval '2 days');
select set_config('wmt.test_now', now()::text, true) is null;
select pg_temp.as_user('91a00000-0000-4000-8000-0000000000f1');
select is(public.admin_membership_due('91a00000-0000-4000-8000-000000000001', '91a00000-0000-4000-8000-0000000000e1') ->> 'months', '12',
  'PLANS-01: the owner is shown that it records 12 months');
select throws_ok($$ select public.admin_mark_membership_paid('91a00000-0000-4000-8000-000000000001', '91a00000-0000-4000-8000-0000000000e1',
  'plans01-transfer-e', 500000) $$, 'P0001', 'amount_changed', 'PLANS-01: a N5,000 transfer can''t be recorded as her 12-month plan');
select lives_ok($$ select public.admin_mark_membership_paid('91a00000-0000-4000-8000-000000000001', '91a00000-0000-4000-8000-0000000000e1',
  'plans01-transfer-e', 4800000) $$, 'PLANS-01: the owner records E''s transfer, at the amount shown');
reset role;
select is((select current_period_end - (now() + interval '2 days') from public.subscriptions where user_id = '91a00000-0000-4000-8000-0000000000e1'),
  (now() + interval '2 days' + interval '12 months') - (now() + interval '2 days'), 'PLANS-01: E gets the 12 months of her new plan');
select is((select amount_kobo from public.payments where reference = 'plans01-transfer-e'), 4800000::bigint,
  'PLANS-01: at today''s 12-month price, which she chose');

-- Claude 1's review: a payment from before the plans (no plan_id) that is charged back takes back one month, not the
-- 12 of the plan she is on by then.
-- Her time ends in the middle of a month: 14 months from 29, 30 or 31 December 2026 is 29 February 2028, a month's last
-- day, and a month back from there is 31 January, not 29.
create function pg_temp.mid(p_months integer) returns timestamptz language sql stable as $$
  select date_trunc('month', now()) + make_interval(months => p_months, days => 14) $$;
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
values ('91a00000-0000-4000-8000-000000000001', '91a00000-0000-4000-8000-0000000000c1', pg_temp.plan_of(3), 'active',
        now() - interval '10 days', pg_temp.mid(14), pg_temp.mid(14))
on conflict do nothing;
update public.subscriptions set plan_id = pg_temp.plan_of(3), current_period_start = now() - interval '10 days',
       current_period_end = pg_temp.mid(14), next_charge_at = pg_temp.mid(14)
 where user_id = '91a00000-0000-4000-8000-0000000000c1';
insert into public.payments (space_id, user_id, reference, amount_kobo, currency, kind, status, paid_at, verified_at, paystack_id)
values ('91a00000-0000-4000-8000-000000000001', '91a00000-0000-4000-8000-0000000000c1', 'plans01-old-december', 500000, 'NGN', 'membership',
        'success', now() - interval '20 days', now() - interval '20 days', 910001);
select is(public.apply_payment_reversal('plans01-old-december', 'chargeback', 500000), 'applied', 'PLANS-01: an old N5,000 payment is charged back');
select is((select current_period_end from public.subscriptions where user_id = '91a00000-0000-4000-8000-0000000000c1'),
  pg_temp.mid(14) - interval '1 month', 'PLANS-01: it takes back one month, not her 3-month plan''s three');

-- Switched off again (Reviewer, decision 3): a move already chosen is ignored; she renews monthly.
insert into auth.users (id, email) values ('91a00000-0000-4000-8000-0000000000a7', 'plans-g@example.test');
insert into public.memberships (space_id, user_id, role) values ('91a00000-0000-4000-8000-000000000001', '91a00000-0000-4000-8000-0000000000a7', 'member');
insert into public.billing_customers (id, space_id, user_id, email)
values ('91a00000-0000-4000-8000-0000000000a8', '91a00000-0000-4000-8000-000000000001', '91a00000-0000-4000-8000-0000000000a7', 'plans-g@example.test');
insert into public.payment_methods (id, space_id, customer_id, authorization_code, channel, reusable, is_default)
values ('91a00000-0000-4000-8000-0000000000a9', '91a00000-0000-4000-8000-000000000001', '91a00000-0000-4000-8000-0000000000a8',
        'AUTH_plans01_g', 'card', true, true);
insert into public.subscriptions (space_id, user_id, plan_id, next_plan_id, status, payment_method_id, current_period_start, current_period_end, next_charge_at)
values ('91a00000-0000-4000-8000-000000000001', '91a00000-0000-4000-8000-0000000000a7', '91a00000-0000-4000-8000-000000000002',
        pg_temp.plan_of(12), 'active', '91a00000-0000-4000-8000-0000000000a9', now() - interval '31 days', now() - interval '1 hour', now() - interval '1 hour');
update public.platform_flags set enabled = false where key = 'long_plans';
select is((select (to_jsonb(r) ->> 'amount_kobo')::bigint from public.claim_renewals(50) r where r.email = 'plans-g@example.test'), 500000::bigint,
  'PLANS-01: switched off, a chosen 12-month move is ignored: her renewal charges N5,000');
select pg_temp.as_user('91a00000-0000-4000-8000-0000000000a7');
select is(public.membership_plans('91a00000-0000-4000-8000-000000000001') -> 'next', 'null'::jsonb, 'PLANS-01: and the app is told of no move');
reset role;
update public.platform_flags set enabled = true where key = 'long_plans';

-- WMT's monthly fee changes: the monthly plan is replaced, the longer ones stay.
update public.space_settings set membership_fee_kobo = 600000 where space_id = (select id from public.spaces where slug = 'wmt');
select is((select count(*)::int from public.member_plans p join public.spaces s on s.id = p.space_id where s.slug = 'wmt' and p.offered), 3,
  'PLANS-01: a new monthly fee leaves the 3, 6 and 12-month plans on offer');

-- Who can call what.
select ok(not has_function_privilege('anon', 'public.admin_membership_due(uuid,uuid)', 'execute')
          and not has_function_privilege('anon', 'public.admin_mark_membership_paid(uuid,uuid,text,bigint)', 'execute'),
  'PLANS-01: signed-out visitors can''t see or record what a member owes');
select ok(not has_function_privilege('authenticated', 'public.begin_membership_payment(uuid,uuid,text,uuid)', 'execute')
          and not has_function_privilege('anon', 'public.choose_next_plan(uuid,uuid)', 'execute')
          and not has_function_privilege('anon', 'public.save_member_plans(uuid,jsonb)', 'execute'),
  'PLANS-01: only the Worker starts a payment; signed-out visitors call nothing');

select * from finish();
rollback;
