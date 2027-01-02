-- PAYMENT-EMAIL (20270222997595): one email after each membership payment that gave time, from the start time on, never twice. What
-- it says is what Membership says. Nothing of it runs inside a payment. Made-up people and days only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select no_plan();
-- The switch may be on in a restored copy. Only there is "made switched off" skipped: a fresh database has no people, and still checks it.
select set_config('wmt.live_on', (exists (select 1 from public.profiles) and enabled)::text, true) from public.platform_flags where key = 'payment_email';

create function pg_temp.u(p text) returns uuid language sql as $$ select ('e3300000-0000-4000-8000-0000000000' || p)::uuid $$;
create function pg_temp.s() returns uuid language sql as $$ select 'e3300000-0000-4000-8000-0000000000a0'::uuid $$;
create function pg_temp.plan(n int) returns uuid language sql as $$ select ('e3300000-0000-4000-8000-0000000000b' || to_hex(n))::uuid $$;
create function pg_temp.at(t text) returns boolean language sql as $$ select set_config('wmt.test_now', t, true) is null $$;
create function pg_temp.ref(p text) returns text language sql as $$ select 'wmt_pe_' || p || '_' || extract(epoch from private.rules_now())::bigint $$;
-- A checkout opened now, on a plan of p_months.
create function pg_temp.opens(p text, p_months int default 1, p_kind public.payment_kind default 'membership', p_ref text default null) returns text language plpgsql as $$
declare v_ref text := coalesce(p_ref, pg_temp.ref(p));
        v_amount bigint := case when p_kind = 'other' then 5000 else (select amount_kobo from public.member_plans where id = pg_temp.plan(p_months)) end;
        v_invoice uuid;
begin
  insert into public.invoices (space_id, user_id, kind, amount_kobo, currency, status, due_at, plan_id)
  values (pg_temp.s(), pg_temp.u(p), p_kind, v_amount, 'NGN', 'open', private.rules_now(), pg_temp.plan(p_months)) returning id into v_invoice;
  insert into public.payments (space_id, user_id, invoice_id, kind, status, amount_kobo, currency, reference, created_at, plan_id)
  values (pg_temp.s(), pg_temp.u(p), v_invoice, p_kind, 'pending', v_amount, 'NGN', v_ref, private.rules_now(), pg_temp.plan(p_months));
  return v_ref;
end $$;
-- It arrives now, as the webhook and the sweep both say it. Stamped by the made-up day, never the real clock.
create function pg_temp.lands(p_ref text, p_card jsonb default null, p_paid timestamptz default null) returns text language plpgsql as $$
declare v_said text;
begin
  v_said := public.apply_payment_success(p_ref, jsonb_build_object('status', 'success', 'currency', 'NGN',
    'amount', (select amount_kobo from public.payments where reference = p_ref), 'paid_at', coalesce(p_paid, private.rules_now()),
    'channel', case when p_card is null then 'bank_transfer' else 'card' end, 'customer', '{"email":"made-up@example.test"}'::jsonb,
    'authorization', case when p_card is not null then jsonb_build_object('reusable', true, 'authorization_code', 'AUTH_' || p_ref, 'exp_month', '12', 'exp_year', '2030') || p_card end));
  update public.payments set verified_at = private.rules_now() where reference = p_ref and verified_at is not null;
  return v_said;
end $$;
create function pg_temp.pays(p text, p_months int default 1, p_card jsonb default null) returns text language sql as $$
  select pg_temp.lands(pg_temp.opens(p, p_months), p_card) $$;
create function pg_temp.out(p text) returns text language sql as $$
  select string_agg(e.status || coalesce(':' || e.note, ''), ', ' order by e.queued_at, e.status) from private.payment_emails e where e.user_id = pg_temp.u(p) $$;
-- Asks for nothing, but every payment that's due one gets its row.
create function pg_temp.looks() returns void language sql as $$ select public.claim_payment_emails(0, 1000) $$;
-- The newest payment's email.
create function pg_temp.says(p text) returns jsonb language sql as $$
  select private.payment_email_facts(x.id) from public.payments x where x.user_id = pg_temp.u(p) and x.status in ('success', 'reversed') order by x.created_at desc, x.reference desc limit 1 $$;
create function pg_temp.flag(p_on boolean) returns void language sql as $$ update public.platform_flags set enabled = p_on where key = 'payment_email' $$;
create temp table claimed (n int, v jsonb);
-- Only this test's rows count: no other payment is due an email, and the outbox starts empty.
update public.payments set paid_at = '2026-12-01', verified_at = '2026-12-01' where coalesce(paid_at, verified_at) >= (select send_from from private.payment_email_state);
delete from private.payment_emails;
update private.payment_email_state set hold_until = null;

select pg_temp.at('2026-12-01 09:00+00');
create temp table people as select x from unnest(array['01','11','12','13','14','15','16','17','18','19','20','21','22','23','24','25','26','27','28','29','30','31','32','33','34','35','36','37','38','39','40']) x;
insert into auth.users (id, email) select pg_temp.u(x), 'pe-' || x || '@example.test' from people;
update public.profiles set first_name = 'Made-up ' || right(id::text, 2), time_zone = 'Africa/Lagos' where id in (select pg_temp.u(x) from people);
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'pe-space', 'Made-up group');
insert into public.space_settings (space_id) values (pg_temp.s());
insert into public.memberships (space_id, user_id, role)
select pg_temp.s(), pg_temp.u(x), (case x when '01' then 'owner' else 'member' end)::public.space_role from people;
insert into public.member_plans (id, space_id, name, amount_kobo, interval_months, trial_days, active, offered) values
  (pg_temp.plan(1), pg_temp.s(), 'Monthly', 500000, 1, 10, true, false), (pg_temp.plan(3), pg_temp.s(), '3 months', 1350000, 3, 0, false, true),
  (pg_temp.plan(6), pg_temp.s(), '6 months', 2600000, 6, 0, false, true), (pg_temp.plan(12), pg_temp.s(), '12 months', 5000000, 12, 0, false, true);
-- Paid to the end of December, and due as the 1st begins in Lagos.
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
select pg_temp.s(), pg_temp.u(x), pg_temp.plan(1), 'active', '2026-11-30 23:00+00', '2026-12-31 23:00+00', '2026-12-31 23:00+00' from people where x not in ('01', '17', '18', '35');
-- 17: in the free days, to the lock on 10 January.
insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at) values (pg_temp.s(), pg_temp.u('17'), pg_temp.plan(1), 'trialing', '2027-01-10 22:00+00');

-- Who may use it ---------------------------------------------------------------------------------------------------------------
select ok(not has_function_privilege(r, 'public.claim_payment_emails(integer, integer, text)', 'execute')
          and not has_function_privilege(r, 'public.report_payment_email(uuid, text, text)', 'execute')
          and not has_table_privilege(r, 'private.payment_emails', 'select'), r || ' can''t claim, report or read the outbox')
  from unnest(array['anon', 'authenticated']) r;
select ok(has_function_privilege('service_role', 'public.claim_payment_emails(integer, integer, text)', 'execute')
          and has_function_privilege('service_role', 'public.report_payment_email(uuid, text, text)', 'execute'), 'the Worker can');
select ok((select relrowsecurity from pg_class where oid = 'private.payment_emails'::regclass), 'the outbox has row level security');
select is((select array_agg(column_name::text order by ordinal_position) from information_schema.columns where table_schema = 'private' and table_name = 'payment_emails'),
  array['id','payment_id','space_id','user_id','status','tries','queued_at','next_try_at','claimed_at','sent_at','note'],
  'the outbox holds ids, times and a state: no name, address, amount or date of a membership');

-- Off, and the start time ------------------------------------------------------------------------------------------------------
select case when current_setting('wmt.live_on') = 'true' then skip('payment_email: payment_email has been switched on since it was made', 1) else
  is((select enabled from public.platform_flags where key = 'payment_email'), false, 'it starts off') end;
update public.platform_flags set enabled = false where key = 'payment_email';
select is((select send_from from private.payment_email_state), '2026-12-30 23:00+00'::timestamptz, 'and counts from midnight in Lagos as 31 December begins');
-- 11 pays a minute before it, 12 on the minute, 36 later that day by the owner's hand, for 3 months; 35 was paid in the old app.
select pg_temp.at('2026-12-30 22:59+00');
select is(pg_temp.pays('11'), 'applied', 'off: a payment is applied');
select pg_temp.at('2026-12-30 23:00+00');
select pg_temp.pays('12');
select pg_temp.at('2026-12-31 11:00+00');
update public.platform_flags set enabled = true where key = 'long_plans';
update public.subscriptions set plan_id = pg_temp.plan(3) where user_id = pg_temp.u('36');
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('01'), 'role', 'authenticated')::text, true);
set local role authenticated;
select public.admin_mark_membership_paid('e3300000-0000-4000-8000-0000000000a0', 'e3300000-0000-4000-8000-000000000036', 'HAND-PE-36');
reset role;
select set_config('request.jwt.claims', null, true);
update public.platform_flags set enabled = false where key = 'long_plans';
insert into public.payments (space_id, user_id, reference, amount_kobo, currency, kind, status, channel, paid_at, verified_at)
values (pg_temp.s(), pg_temp.u('35'), 'legacy-pe-35', 500000, 'NGN', 'membership', 'success', 'other', private.rules_now(), private.rules_now());
select is(jsonb_array_length(public.claim_payment_emails(10, 100)), 0, 'off: a claim gives nothing');
select is((select count(*)::int from private.payment_emails), 0, 'and writes nothing');
select pg_temp.flag(true);
insert into claimed select 0, public.claim_payment_emails(10, 100);
select is((select jsonb_agg(x ->> 'email') from claimed, jsonb_array_elements(v) x where n = 0), '["pe-12@example.test", "pe-36@example.test"]',
  'on: those who paid since the start time and had none, oldest first; not the one before it, nor one from the old app');
select is((select v -> 1 from claimed where n = 0) - array['id', 'email', 'name'], '{"amount_kobo": 1350000, "currency": "NGN", "months": 3, "paid_on": "2026-12-31", "channel": "other",
  "by_hand": true, "card": null, "from": "2027-01-01", "to": "2027-03-31", "paid_up_to": "2027-03-31", "free_days_waiting": null,
  "next": {"on": "2027-04-01", "at": null, "amount_kobo": 1350000, "currency": "NGN", "months": 3, "new_plan": false, "days": 5, "card": null}}'::jsonb,
  '3 months recorded by hand on 31 December: by hand, paid up to 31 March, and the plan''s own amount next, paid by themselves');
select public.report_payment_email((x ->> 'id')::uuid, 'sent') from claimed, jsonb_array_elements(v) x where n = 0;
select pg_temp.flag(false); select pg_temp.flag(true);
select is(jsonb_array_length(public.claim_payment_emails(10, 100)), 0, 'off and on again: nobody gets a second one');
select pg_temp.at('2027-01-01 09:00+00');

-- A card renewal, whole --------------------------------------------------------------------------------------------------------
create temp table r13 as select pg_temp.opens('13') as ref;
select is(pg_temp.lands((select ref from r13), '{"brand":"visa ","last4":"4242"}'), 'applied', 'a card payment is applied');
select is(pg_temp.lands((select ref from r13), '{"brand":"visa ","last4":"4242"}'), 'already', 'the same one again, from the webhook or the sweep');
select pg_temp.looks();
select is(pg_temp.out('13'), 'waiting', 'one email waits');
insert into claimed select 1, public.claim_payment_emails(2, 100);
select is((select v -> 0 from claimed where n = 1) - 'id', '{"email": "pe-13@example.test", "name": "Made-up 13", "amount_kobo": 500000, "currency": "NGN", "months": 1,
  "paid_on": "2027-01-01", "channel": "card", "by_hand": false, "card": {"brand": "visa", "last4": "4242"}, "from": "2027-01-01", "to": "2027-01-31", "paid_up_to": "2027-01-31", "free_days_waiting": null,
  "next": {"on": "2027-02-01", "at": null, "amount_kobo": 500000, "currency": "NGN", "months": 1, "new_plan": false, "days": 5, "card": {"brand": "visa", "last4": "4242"}}}'::jsonb,
  'a card payment on 1 January: covers 1 to 31 January, paid up to the 31st, next on 1 February from the card');
select is(jsonb_array_length(public.claim_payment_emails(2, 100)), 0, 'claimed once, not twice');
select public.report_payment_email((select (v -> 0 ->> 'id')::uuid from claimed where n = 1), 'sent');
select is(pg_temp.out('13'), 'sent', 'sent');
select pg_temp.lands((select ref from r13));
select pg_temp.looks();
select is(pg_temp.out('13'), 'sent', 'confirmed yet again: still one email');

-- 3, 6 and 12 months by transfer ------------------------------------------------------------------------------------------------
select pg_temp.pays('14', 3), pg_temp.pays('15', 6), pg_temp.pays('16', 12);
select is((select jsonb_agg(jsonb_build_array(f ->> 'months', f ->> 'amount_kobo', f ->> 'channel', f -> 'card', f ->> 'from', f ->> 'to', f ->> 'paid_up_to', f -> 'next' ->> 'on', f -> 'next' ->> 'amount_kobo', f -> 'next' -> 'card') order by x)
             from (select x, pg_temp.says(x) f from unnest(array['14','15','16']) x) q),
  '[["3", "1350000", "bank_transfer", null, "2027-01-01", "2027-03-31", "2027-03-31", "2027-04-01", "1350000", null],
    ["6", "2600000", "bank_transfer", null, "2027-01-01", "2027-06-30", "2027-06-30", "2027-07-01", "2600000", null],
    ["12", "5000000", "bank_transfer", null, "2027-01-01", "2027-12-31", "2027-12-31", "2028-01-01", "5000000", null]]'::jsonb,
  '3, 6 and 12 months by transfer: the whole time, and the same plan next, paid by hand');

-- In the free days ---------------------------------------------------------------------------------------------------------------
select pg_temp.at('2027-01-03 12:00+00');
select pg_temp.pays('17');
select is(pg_temp.says('17') - array['email','name','currency','channel','by_hand','card'], '{"amount_kobo": 500000, "months": 1, "paid_on": "2027-01-03", "from": "2027-01-11", "to": "2027-02-10", "paid_up_to": "2027-02-10",
  "free_days_waiting": null, "next": {"on": "2027-02-10", "at": "23:00", "amount_kobo": 500000, "currency": "NGN", "months": 1, "new_plan": false, "days": 5, "card": null}}'::jsonb,
  'paid in the free days: the month starts when they end, and it''s due at the lock on its last day, as Membership says');
-- 18 pays before their first check-in: everything moves on when it comes.
select pg_temp.pays('18');
select is(jsonb_build_array(pg_temp.says('18') ->> 'free_days_waiting', pg_temp.says('18') ->> 'from', pg_temp.says('18') ->> 'paid_up_to'), '["10", "2027-01-13", "2027-02-12"]', 'paid before the first check-in: it says the 10 days are still to start');
select private.start_kept_free_days(pg_temp.s(), pg_temp.u('18'), '2027-01-03');
select is(pg_temp.says('18') ->> 'free_days_waiting', null, 'once they''ve started, it doesn''t');

-- Late, by card and by the owner ---------------------------------------------------------------------------------------------------
select pg_temp.at('2027-01-04 09:00+00');
update public.subscriptions set status = 'past_due', unpaid_since = '2026-12-31 23:00+00', grace_ends_at = '2027-01-06 22:00+00' where user_id in (pg_temp.u('19'), pg_temp.u('20'));
select pg_temp.pays('19');
select is(jsonb_build_array(pg_temp.says('19') ->> 'paid_on', pg_temp.says('19') ->> 'from', pg_temp.says('19') ->> 'to', pg_temp.says('19') -> 'next' ->> 'on'),
  '["2027-01-04", "2027-01-01", "2027-01-31", "2027-02-01"]', 'paid late, inside the days to pay: the date stays');
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('01'), 'role', 'authenticated')::text, true);
set local role authenticated;
select public.admin_mark_membership_paid('e3300000-0000-4000-8000-0000000000a0', 'e3300000-0000-4000-8000-000000000020', 'TRANSFER-PE-20');
select public.admin_mark_membership_paid('e3300000-0000-4000-8000-0000000000a0', 'e3300000-0000-4000-8000-000000000020', 'TRANSFER-PE-20');
reset role;
select set_config('request.jwt.claims', null, true);
select pg_temp.looks();
select is(pg_temp.out('20'), 'waiting', 'the owner marks one paid, twice: one email');
select is(jsonb_build_array(pg_temp.says('20') -> 'by_hand', pg_temp.says('20') -> 'card', pg_temp.says('20') ->> 'to'), '[true, null, "2027-01-31"]', 'and it knows it was by hand');

-- 31 January, and the end of a month --------------------------------------------------------------------------------------------------
select pg_temp.at('2027-01-31 12:00+00');
update public.subscriptions set status = 'ended' where user_id = pg_temp.u('21');
select pg_temp.pays('21');
select is(jsonb_build_array(pg_temp.says('21') ->> 'paid_on', pg_temp.says('21') ->> 'from', pg_temp.says('21') ->> 'to', pg_temp.says('21') -> 'next' ->> 'on', pg_temp.says('21') -> 'next' ->> 'at'),
  '["2027-01-31", "2027-01-31", "2027-02-27", "2027-02-28", null]', 'a month started on 31 January at 1pm: to 27 February, next on the 28th');
select pg_temp.at('2027-01-31 22:30+00');   -- 23:30 in Lagos, after the lock
select pg_temp.pays('22');
select is(jsonb_build_array(pg_temp.says('22') ->> 'paid_on', pg_temp.says('22') ->> 'from', pg_temp.says('22') ->> 'to', pg_temp.says('22') ->> 'paid_up_to'),
  '["2027-01-31", "2027-01-01", "2027-01-31", "2027-01-31"]', '30 days late, at 23:30 on the 31st: still January''s fee, paid up to the end of tonight');
select pg_temp.at('2027-01-31 23:30+00');   -- 00:30 on 1 February in Lagos
select pg_temp.pays('23');
select is(pg_temp.says('23') ->> 'paid_on', '2027-02-01', 'paid at 00:30 on the 1st: that''s the day it says, not the 31st');

-- The last paid day, case by case: the same list as src/lib and workers/notify/src/paymentEmail.test.ts.
insert into public.spaces (id, slug, name) values (pg_temp.u('a1'), 'pe-early', 'Made-up, locks at 1am');
insert into public.space_settings (space_id, lock_time) values (pg_temp.u('a1'), '01:00');
select is(private.payment_email_last_day(sp, pg_temp.u('11'), t::timestamptz), d::date, 'last paid day: ' || t || ', ' || l)
  from (values (pg_temp.s(), '2026-12-31 23:00+00', '2026-12-31', 'ends at midnight'), (pg_temp.s(), '2027-02-10 22:00+00', '2027-02-10', 'ends at the 11pm lock'),
               (pg_temp.s(), '2027-02-10 21:59+00', '2027-02-09', 'a minute before it'), (pg_temp.s(), '2027-02-03 13:00+00', '2027-02-02', 'mid-afternoon'),
               (pg_temp.u('a1'), '2027-01-31 23:00+00', '2027-01-30', 'midnight, 1am lock'), (pg_temp.u('a1'), '2027-02-01 00:00+00', '2027-01-31', 'the 1am lock')) c(sp, t, d, l);

-- What comes next -----------------------------------------------------------------------------------------------------------------
select pg_temp.at('2027-01-05 09:00+00');
select pg_temp.pays('24', 1, '{"brand":"mastercard","last4":"1111"}'), pg_temp.pays('25', 1, '{"brand":"visa","last4":"2222"}'), pg_temp.pays('26', 1, '{"brand":"visa","last4":"3333"}'),
       pg_temp.pays('27', 1, '{"brand":"visa","last4":"4444","exp_month":"1","exp_year":"2027"}'), pg_temp.pays('28', 1, '{"brand":"visa","last4":"5555","exp_month":"2","exp_year":"2027"}');
update public.subscriptions set next_plan_id = pg_temp.plan(3) where user_id = pg_temp.u('24');
select is(pg_temp.says('24') -> 'next' ->> 'amount_kobo', '500000', 'a longer plan chosen, but longer plans are off: their own amount');
update public.platform_flags set enabled = true where key = 'long_plans';
select is(pg_temp.says('24') -> 'next', '{"on": "2027-02-01", "at": null, "amount_kobo": 1350000, "currency": "NGN", "months": 3, "new_plan": true, "days": 5, "card": {"brand": "mastercard", "last4": "1111"}}'::jsonb,
  'on: the next payment is the longer plan''s');
select is(pg_temp.says('24') ->> 'amount_kobo', '500000', 'and what they paid is still what they paid');
update public.payment_methods set disabled_at = private.rules_now() where last4 = '2222';
select is(pg_temp.says('25') -> 'next' -> 'card', 'null'::jsonb, 'a card that''s been disabled counts as none');
select is(pg_temp.says('25') -> 'card' ->> 'last4', '2222', 'though it''s still what they paid with');
select is(pg_temp.says('27') -> 'next' -> 'card', 'null'::jsonb, 'a card that runs out before the next payment counts as none');
select is(pg_temp.says('28') -> 'next' -> 'card' ->> 'last4', '5555', 'one that runs out at the end of that month still works');
-- Cancelled between the payment and the email.
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('26'), 'role', 'authenticated')::text, true);
set local role authenticated;
select public.cancel_membership('e3300000-0000-4000-8000-0000000000a0', 0);
reset role;
select set_config('request.jwt.claims', null, true);
select is(jsonb_build_array(pg_temp.says('26') -> 'next', pg_temp.says('26') ->> 'ends_on', pg_temp.says('26') ->> 'paid_up_to'), '[null, "2027-01-31", "2027-01-31"]', 'ending: no next payment, and the day it ends');

-- Never ---------------------------------------------------------------------------------------------------------------------------
-- 29 has two checkouts open and pays both.
create temp table two as select pg_temp.opens('29', 1, 'membership', 'wmt_pe_29_first') as a, pg_temp.opens('29', 1, 'membership', 'wmt_pe_29_second') as b;
select pg_temp.at('2027-01-05 09:01+00');
select pg_temp.lands(a) from two;
select pg_temp.at('2027-01-05 09:02+00');
select pg_temp.lands(b) from two;
select ok(private.gave_no_month((select id from public.payments where reference = 'wmt_pe_29_second')), '(the second gave nothing)');
-- 30 cancels, and a payment begun before that arrives.
create temp table gone as select pg_temp.opens('30') as ref;
select pg_temp.at('2027-01-05 09:03+00');
update public.subscriptions set status = 'cancelled', cancelled_at = private.rules_now(), next_charge_at = null where user_id = pg_temp.u('30');
select pg_temp.lands(ref) from gone;
-- 31 checks a card, 32 pays an early-exit charge.
select pg_temp.lands(pg_temp.opens('31', 1, 'other', 'wmt_c_pe_31'), '{"brand":"visa","last4":"9999"}'), pg_temp.lands(pg_temp.opens('32', 1, 'early_exit'));
select pg_temp.looks();
select is(jsonb_build_array(pg_temp.out('31'), pg_temp.out('32')), '[null, null]', 'a card check and an early-exit charge queue nothing');
-- 33 is refunded and 34 charged back while the email waits. 35 paid and then asked to be deleted.
select pg_temp.pays('33'), pg_temp.pays('34'), pg_temp.pays('35');
select pg_temp.looks();
select public.apply_payment_reversal((select reference from public.payments where user_id = pg_temp.u('33')), 'refund', 500000, 33),
       public.apply_payment_reversal((select reference from public.payments where user_id = pg_temp.u('34')), 'chargeback', 500000);
update public.profiles set deletion_requested_at = private.rules_now() where id = pg_temp.u('35');
do $$ begin for i in 1 .. 12 loop perform public.claim_payment_emails(10, 1000); end loop; end $$;
select is(jsonb_build_array(pg_temp.out('30'), pg_temp.out('33'), pg_temp.out('34'), pg_temp.out('35')),
  '["skipped:no_time", "skipped:refunded", "skipped:refunded", "skipped:leaving"]', 'after cancelling, refunded, charged back, or leaving for good: no email');
select is((select array_agg(e.status order by p.reference) from private.payment_emails e join public.payments p on p.id = e.payment_id where p.user_id = pg_temp.u('29')),
  array['sending', 'skipped'], 'two checkouts, both paid: one email');
select is((select count(*)::int from private.payment_emails where note like 'error%'), 0, 'none of them failed to be worked out');

-- It can't touch the payment --------------------------------------------------------------------------------------------------------
select is((select count(*)::int from pg_trigger t join pg_proc p on p.oid = t.tgfoid where p.proname ~ 'payment_email'), 0, 'nothing of it runs inside a payment, or anywhere else');
select is((select count(*)::int from pg_proc where pronamespace in ('public'::regnamespace, 'private'::regnamespace) and prosrc ~ 'payment_email' and proname !~ 'payment_email'), 1,
  'and only Download my data knows it');

-- Tries, and the day's limit -----------------------------------------------------------------------------------------------------------
delete from private.payment_emails;
update public.payments set paid_at = '2026-06-01' where space_id = pg_temp.s();   -- the ones above are over
update private.payment_email_state set send_from = '2027-01-06 00:00+01';
select pg_temp.at('2027-01-06 09:00+00');
select pg_temp.pays('37'), pg_temp.pays('38'), pg_temp.pays('39');
create function pg_temp.claims(p_daily int default 100, p_limit int default 1) returns uuid language sql as $$ select (public.claim_payment_emails(p_limit, p_daily) -> 0 ->> 'id')::uuid $$;
create temp table one as select pg_temp.claims(1) as id;
select isnt((select id from one), null, 'a limit of 1 a day: one goes');
select is(pg_temp.claims(1), null, 'and no more today');
select public.report_payment_email((select id from one), 'sent');
select pg_temp.at('2027-01-06 23:59+00');
select is(pg_temp.claims(1), null, 'nor at the end of it');
select pg_temp.at('2027-01-07 00:01+00');
update one set id = pg_temp.claims(1);
select isnt((select id from one), null, 'the next day the next one goes: it waited, it wasn''t dropped');
-- Refused: again after 5 minutes, 30, 2 hours and 12 hours, then no more.
select public.report_payment_email((select id from one), 'refused', 'invalid_parameter');
update private.payment_emails set next_try_at = '2028-01-01' where status = 'waiting' and id <> (select id from one);
create function pg_temp.tries() returns text[] language plpgsql as $$
declare v_at timestamptz := '2027-01-07 00:01+00'; v_out text[]; w interval; v_id uuid;
begin
  foreach w in array array['5 minutes', '30 minutes', '2 hours', '12 hours']::interval[] loop
    perform pg_temp.at((v_at + w - interval '1 minute')::text);
    if pg_temp.claims() is not null then v_out := v_out || 'too soon'::text; end if;
    v_at := v_at + w;
    perform pg_temp.at(v_at::text);
    v_id := pg_temp.claims();
    v_out := v_out || case when v_id = (select id from one) then 'again' else 'no' end;
    perform public.report_payment_email(v_id, 'refused', 'invalid_parameter');
  end loop;
  return v_out;
end $$;
select is(pg_temp.tries(), array['again', 'again', 'again', 'again'], 'refused: tried again after 5 minutes, 30, 2 hours and 12 hours');
select is((select status || ' ' || tries || ' ' || note from private.payment_emails where id = (select id from one)), 'failed 5 invalid_parameter', 'five tries, then no more');
-- Taken or perhaps taken: never again.
update private.payment_emails set next_try_at = private.rules_now() where status = 'waiting';
update one set id = pg_temp.claims();
select pg_temp.at('2027-01-08 09:00+00');
select is(pg_temp.claims(), null, 'claimed and never heard of again: not sent a second time');
select is((select status from private.payment_emails where id = (select id from one)), 'unsure', 'it''s unsure');
select public.report_payment_email((select id from one), 'refused', 'x');
select is((select status from private.payment_emails where id = (select id from one)), 'unsure', 'and a late no doesn''t bring it back');
select public.report_payment_email((select id from one), 'sent');
select public.report_payment_email((select id from one), 'refused', 'x');
select is((select status from private.payment_emails where id = (select id from one)), 'sent', 'a late yes is kept, for good');
select throws_ok($$ select public.report_payment_email(null, 'maybe') $$, '22023', 'bad_result', 'any other answer is refused');
-- Brevo is refusing everything: nobody's tries are used up, and all of it rests for an hour.
delete from private.payment_emails;
update public.payments set paid_at = '2026-06-01' where user_id = pg_temp.u('39');
select public.report_payment_email(pg_temp.claims(), 'hold', 'made-up@example.test isn''t allowed');
select is(pg_temp.claims(), null, 'on hold: the others wait too');
select is((select string_agg(distinct tries || coalesce(note, '-'), ',') from private.payment_emails), '0-', 'no try is used up, and words that aren''t a plain code aren''t kept');
select pg_temp.at('2027-01-08 10:01+00');
select isnt(pg_temp.claims(), null, 'an hour later it goes on');

-- Turning it off ------------------------------------------------------------------------------------------------------------------------
select is((select count(*)::int from private.payment_emails where status = 'waiting'), 1, 'one is waiting');
select pg_temp.flag(false);
select pg_temp.at('2027-01-08 12:00+00');
select is(pg_temp.claims(), null, 'the flag goes off: it doesn''t go');
select pg_temp.pays('40');
select is(pg_temp.claims(), null, 'nor does a payment made meanwhile');
select pg_temp.flag(true);
select is((select jsonb_agg(x ->> 'email' = 'pe-40@example.test' order by x ->> 'email') from jsonb_array_elements(public.claim_payment_emails(10, 100)) x), '[false, true]',
  'on again: the one waiting goes, and the new one after it');
select is((select count(*)::int from private.payment_emails where status in ('sending', 'unsure')), 3, 'and the one already handed over didn''t go again');
-- One group's own switch.
insert into public.feature_flags (space_id, key, enabled, reason) values (pg_temp.s(), 'payment_email', false, 'made up');
select pg_temp.pays('31');
select is(pg_temp.claims(), null, 'off for this group only: nothing');
delete from public.feature_flags where key = 'payment_email' and space_id = pg_temp.s();
-- On staging it's one address or nobody.
select is(public.claim_payment_emails(10, 100, 'somebody-else@example.test'), '[]'::jsonb, 'the one address allowed isn''t theirs: nothing');
select is(public.claim_payment_emails(10, 100, 'PE-31@example.test') -> 0 ->> 'email', 'pe-31@example.test', 'it is: theirs, and only theirs');

-- Their data --------------------------------------------------------------------------------------------------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('40'), 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select jsonb_agg(x - 'payment_id' - 'queued_at') from jsonb_array_elements(public.export_my_data() -> 'payment_emails') x), '[{"status": "sending", "sent_at": null}]', 'Download my data has it');
reset role;
select set_config('request.jwt.claims', null, true);
update public.profiles set deletion_requested_at = private.rules_now() where id = pg_temp.u('40');
select ok(private.delete_account(pg_temp.u('40')), 'the account is deleted');
select is((select count(*)::int from private.payment_emails where user_id = pg_temp.u('40')), 0, 'and its emails'' rows go with it');
select is((select count(*)::int from public.payments where space_id = pg_temp.s() and user_id is null), 1, 'the payment record stays, without the person');

-- D-08's reminders stay apart.
select is((select count(*)::int from public.notifications where user_id in (select pg_temp.u(x) from people) and email_status <> 'off'), 0, 'no reminder email was queued');
select * from finish();
rollback;
