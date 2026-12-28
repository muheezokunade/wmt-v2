-- FREE-DAYS (Muheez, 22 Dec): paying during the free trial keeps the free days left. The first paid month starts when the
-- trial would have ended. Trials here start on 2 Mar 2027 and run 10 days, to the lock of 11 Mar.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(56);
create or replace function private.pause_fee_rule_from() returns date language sql immutable set search_path = '' as $r$ select date '2000-01-01' $r$;  -- PAUSE-FEE: made from the start date on: a pause doesn't move a fee date

select set_config('wmt.test_now', '2027-03-01 08:00+00', true);
create function pg_temp.u(n integer) returns uuid language sql as $$ select ('0fd00000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.sp() returns uuid language sql as $$ select '0fd00000-0000-4000-8000-0000000000a1'::uuid $$;
insert into auth.users (id, email) select pg_temp.u(n), 'fd-' || n || '@example.test' from generate_series(0, 26) n;
insert into public.spaces (id, slug, name) values (pg_temp.sp(), 'free-days', 'Free days');
insert into public.member_plans (id, space_id, name, amount_kobo, trial_days) values ('0fd00000-0000-4000-8000-0000000000b1', pg_temp.sp(), 'Monthly', 500000, 10);
insert into public.space_settings (space_id, salah_built_in, membership_fee_kobo, trial_days) values (pg_temp.sp(), true, 500000, 10);
insert into public.memberships (space_id, user_id, role) select pg_temp.sp(), pg_temp.u(n), case when n = 0 then 'owner' else 'member' end::public.space_role from generate_series(0, 26) n;

create function pg_temp.at(p_now text) returns void language sql as $$ select set_config('wmt.test_now', p_now, true) $$;
create function pg_temp.sub(n integer) returns public.subscriptions language sql as $$
  select * from public.subscriptions where user_id = pg_temp.u(n) order by created_at desc limit 1 $$;
create function pg_temp.checkout(n integer) returns text language sql as $$
  select public.begin_membership_payment(pg_temp.sp(), pg_temp.u(n), 'fd-' || n || '@example.test') ->> 'reference' $$;
create sequence pg_temp.ps start 4800000001;
create function pg_temp.settle(p_reference text) returns text language sql as $$
  select public.apply_payment_success(p_reference, jsonb_build_object('status', 'success', 'amount', 500000, 'currency', 'NGN', 'channel', 'card',
    'paid_at', private.rules_now(), 'id', nextval('pg_temp.ps'), 'customer', jsonb_build_object('customer_code', 'CUS_' || p_reference, 'email', 'x@example.test'))) $$;
create function pg_temp.pay(n integer) returns text language sql as $$ select pg_temp.settle(pg_temp.checkout(n)) $$;
create function pg_temp.period(n integer) returns timestamptz[] language sql as $$
  select array[s.current_period_start, s.current_period_end, s.next_charge_at] from pg_temp.sub(n) s $$;

-- Everyone's first check-in is on 2 March.
select pg_temp.at('2027-03-02 08:00+00');
insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at)
select pg_temp.sp(), pg_temp.u(n), '0fd00000-0000-4000-8000-0000000000b1', 'trialing', private.lock_at(pg_temp.sp(), pg_temp.u(n), '2027-03-11') from unnest(array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13]) n;
create temp table e as select private.lock_at(pg_temp.sp(), pg_temp.u(1), '2027-03-11') as ends;

-- On the first day ----------------------------------------------------------------------------------------------
select is(pg_temp.pay(1), 'applied', 'paid on the first day');
select is(pg_temp.period(1), (select array[ends, ends + interval '1 month', ends + interval '1 month'] from e),
  'the first month starts when the trial would have ended, and the next charge is a month after that');
select is((pg_temp.sub(1)).status::text, 'active', 'active from the day they paid');
select results_eq($$ select i.period_start, i.period_end from public.invoices i join public.payments p on p.invoice_id = i.id where p.user_id = pg_temp.u(1) $$,
  $$ select ends, ends + interval '1 month' from e $$, 'the invoice records the month that payment bought');
select throws_ok($$ select pg_temp.checkout(1) $$, 'P0001', 'already_paid', 'a second payment that day is refused, as for anyone paid up');

-- On the last day -------------------------------------------------------------------------------------------------
select pg_temp.at('2027-03-11 09:00+00');
select pg_temp.pay(2);
select is(pg_temp.period(2), (select array[ends, ends + interval '1 month', ends + interval '1 month'] from e), 'paid on the last day: the same dates');

-- Leaving --------------------------------------------------------------------------------------------------------------
select pg_temp.at('2027-03-05 09:00+00');
select pg_temp.pay(4);
select is(private.exit_quote(pg_temp.sp(), pg_temp.u(4)) - 'subscription_id', jsonb_build_object('status', 'active', 'in_trial', true,
    'access_until', (select ends + interval '1 month' from e), 'days_remaining', 0, 'fee_kobo', 0, 'amount_kobo', 0, 'voice_notes', 0, 'plan_months', 1),
  'leaving in the free days has no charge, and access runs to the end of what they paid for');
select pg_temp.at('2027-03-13 09:00+00');
select is((private.exit_quote(pg_temp.sp(), pg_temp.u(4)) ->> 'days_remaining')::integer, (date '2027-04-11' - date '2027-03-13'), 'after the free days the days left are counted again');

-- A refund ---------------------------------------------------------------------------------------------------------------
select pg_temp.at('2027-03-05 09:00+00');
create temp table r as select pg_temp.checkout(5) as reference;
select pg_temp.settle((select reference from r));
select is(public.apply_payment_reversal((select reference from r), 'refund', 500000, 91), 'applied', 'refunded in the free days');
select results_eq($$ select status::text, trial_ends_at, current_period_end, next_charge_at, grace_ends_at, payment_method_id from pg_temp.sub(5) $$,
  $$ select 'trialing', ends, null::timestamptz, null::timestamptz, null::timestamptz, null::uuid from e $$, 'they are back in their trial, to the same day');
select pg_temp.pay(5);
select is(pg_temp.period(5), (select array[ends, ends + interval '1 month', ends + interval '1 month'] from e), 'and can pay again');

create temp table r6 as select pg_temp.checkout(6) as reference;
select pg_temp.settle((select reference from r6));
select pg_temp.at('2027-03-20 09:00+00');
select public.apply_payment_reversal((select reference from r6), 'refund', 500000, 92);
select results_eq($$ select status::text, grace_ends_at, trial_ends_at from pg_temp.sub(6) $$,
  $$ values ('past_due', '2027-03-25 22:00+00'::timestamptz, null::timestamptz) $$, 'refunded after the free days: past due, until 11pm on the 5th day (FEE-DEADLINE)');

select pg_temp.at('2027-03-05 09:00+00');
create temp table r7 as select pg_temp.checkout(7) as reference;
select pg_temp.settle((select reference from r7));
select pg_temp.at('2027-04-08 09:00+00');
select pg_temp.pay(7);
select public.apply_payment_reversal((select reference from r7), 'refund', 500000, 93);
select is((pg_temp.sub(7)).status::text, 'active', 'the first month refunded and the second kept: still active');
select is((pg_temp.sub(7)).current_period_end, (select ends + interval '1 month' from e), 'one month taken back, no free days with it');

-- Two checkouts open at once -------------------------------------------------------------------------------------------------
select pg_temp.at('2027-03-05 09:00+00');
create temp table two as select pg_temp.checkout(8) as a;
update public.payments set created_at = created_at - interval '3 minutes' where reference = (select a from two);
insert into public.payments (space_id, user_id, invoice_id, reference, amount_kobo, currency, status, plan_id, kind, created_at)
select space_id, user_id, null, 'wmt_fd_second', amount_kobo, currency, 'pending', plan_id, kind, now() - interval '1 minute' from public.payments where reference = (select a from two);
select pg_temp.settle((select a from two));
select pg_temp.settle('wmt_fd_second');
select is(pg_temp.period(8), (select array[ends, ends + interval '1 month', ends + interval '1 month'] from e), 'both paid: one month, after the free days');

-- Recorded by the owner ------------------------------------------------------------------------------------------------------
select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.u(0), 'role', 'authenticated', 'aal', 'aal2')::text, true);
select public.admin_mark_membership_paid(pg_temp.sp(), pg_temp.u(9), 'transfer-fd-9', 500000);
select is(pg_temp.period(9), (select array[ends, ends + interval '1 month', ends + interval '1 month'] from e), 'a transfer the owner records keeps the free days too');

-- A pause booked after paying leaves the date alone (PAUSE-FEE) ----------------------------------------------------------------------------
select pg_temp.pay(10);
insert into public.pauses (space_id, user_id, start_day, end_day) values (pg_temp.sp(), pg_temp.u(10), '2027-03-20', '2027-03-26');
select is((pg_temp.sub(10)).next_charge_at, (select ends + interval '1 month' from e), 'a pause leaves the next charge where it is');
update public.pauses set cancelled_at = private.rules_now() where user_id = pg_temp.u(10);
select is((pg_temp.sub(10)).status::text || ' ' || ((pg_temp.sub(10)).next_charge_at = (select ends + interval '1 month' from e))::text, 'active true', 'and so does cancelling it');

-- While the Space is paused its dates are parked far ahead (MT-05) --------------------------------------------------------------
create temp table late as select pg_temp.checkout(11) as reference;
update public.subscriptions set trial_ends_at = trial_ends_at + interval '876000 hours' where user_id = pg_temp.u(11);
select pg_temp.settle((select reference from late));
select is(pg_temp.period(11), (select array[ends, ends + interval '1 month', ends + interval '1 month'] from e), 'a payment that lands while the Space is paused uses the real date');

select is((pg_temp.sub(11)).free_until, (select ends from e), 'and so do the free days they keep');

-- The reminder -------------------------------------------------------------------------------------------------------------------
insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at)
select pg_temp.sp(), pg_temp.u(0), '0fd00000-0000-4000-8000-0000000000b1', 'trialing', '2027-03-07 22:00+00';  -- 11pm in Lagos, day 10; it's day 8
select private.trial_payments();
select is((select body from public.notifications where user_id = pg_temp.u(0) and dedupe_key like 'trial-pay:%'),
  'If WMT is working for you, stay with us: ₦5,000 a month keeps the platform and community running. Pay now, and your month starts when your 10 days end.', 'the reminder says the free days are kept');

select pg_temp.at('2027-03-11 09:00+00');
create temp table slow as select pg_temp.checkout(13) as reference;
-- After the trial ---------------------------------------------------------------------------------------------------
select pg_temp.at('2027-03-14 09:00+00');
select private.trial_payments();
select is((pg_temp.sub(3)).status::text, 'past_due', 'unpaid when the trial ends');
select pg_temp.pay(3);
select is(pg_temp.period(3), array['2027-03-14 09:00+00', '2027-04-14 09:00+00', '2027-04-14 09:00+00']::timestamptz[], 'paid after the trial: from the day they paid');
select is((pg_temp.sub(13)).status::text, 'past_due', 'a trial that closed before a transfer was confirmed');
select public.apply_payment_success((select reference from slow), jsonb_build_object('status', 'success', 'amount', 500000, 'currency', 'NGN',
  'channel', 'bank_transfer', 'paid_at', '2027-03-11T09:00:00Z', 'id', 4900000001));
select is(pg_temp.period(13), (select array[ends, ends + interval '1 month', ends + interval '1 month'] from e), 'paid on the last day and confirmed later: the free days are kept');
insert into public.subscriptions (space_id, user_id, plan_id, status, ended_at, created_at) values (pg_temp.sp(), pg_temp.u(12), '0fd00000-0000-4000-8000-0000000000b1', 'ended', '2027-01-01', '2020-01-01');
select pg_temp.pay(12);
select is(pg_temp.period(12), array['2027-03-14 09:00+00', '2027-04-14 09:00+00', '2027-04-14 09:00+00']::timestamptz[], 'and so is someone who comes back after an old membership');

-- Paying before the first check-in (Claude 6, 23 Dec) ----------------------------------------------------------------
create function pg_temp.tick(n integer, p_day date) returns void language sql as $$
  insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select t.space_id, t.id, t.owner_id, p_day, true, private.rules_now(), gen_random_uuid()
    from public.tasks t where t.owner_id = pg_temp.u(n) and t.builtin = 'fajr' and t.effective_to is null $$;
create function pg_temp.lock(d date) returns timestamptz language sql as $$ select private.lock_at(pg_temp.sp(), pg_temp.u(14), d) $$;
create function pg_temp.month(d date) returns timestamptz[] language sql as $$ select array[pg_temp.lock(d), pg_temp.lock(d) + interval '1 month', pg_temp.lock(d) + interval '1 month'] $$;

select pg_temp.at('2027-03-02 09:00+00');
select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.u(14), 'role', 'authenticated')::text, true);
select is(public.my_free_days(pg_temp.sp()), pg_temp.lock('2027-03-11'), 'Membership says when a newcomer''s free days would end');
select pg_temp.pay(n) from unnest(array[14, 15, 16, 17, 20, 21, 22, 23, 24, 25]) n;
select is(pg_temp.period(14), pg_temp.month('2027-03-11'), 'paid before the first check-in: the month starts after 10 free days');
select is((pg_temp.sub(14)).free_until, pg_temp.lock('2027-03-11'), 'and the free days are kept');
select is(public.my_free_days(pg_temp.sp()), null, 'once paid, there is nothing more to offer');
select pg_temp.tick(14, '2027-03-02');
select is(pg_temp.period(14), pg_temp.month('2027-03-11'), 'a first check-in the same day changes nothing');

select pg_temp.at('2027-03-05 09:00+00');
select pg_temp.tick(15, '2027-03-05');
select is(pg_temp.period(15), pg_temp.month('2027-03-14'), 'a first check-in three days later moves the free days and the month on by three');
select results_eq($$ select i.period_start, i.period_end from public.invoices i join public.payments p on p.invoice_id = i.id where p.user_id = pg_temp.u(15) $$,
  $$ select (pg_temp.month('2027-03-14'))[1], (pg_temp.month('2027-03-14'))[2] $$, 'and the invoice with it');
select pg_temp.at('2027-03-06 09:00+00');
select pg_temp.tick(15, '2027-03-06');
select is(pg_temp.period(15), pg_temp.month('2027-03-14'), 'the next check-in moves nothing');

select public.apply_payment_reversal((select reference from public.payments where user_id = pg_temp.u(16)), 'refund', 500000, 94);
select pg_temp.tick(16, '2027-03-06');
select results_eq($$ select status::text, trial_ends_at, current_period_end from pg_temp.sub(16) $$, $$ select 'trialing', pg_temp.lock('2027-03-15'), null::timestamptz $$,
  'refunded before the first check-in: an ordinary free trial, 10 days from it');
-- However late it comes (Claude 6's find, 23 Dec): the days ran out by the calendar after a refund, though none was used.
select public.apply_payment_reversal((select reference from public.payments where user_id = pg_temp.u(n)), 'refund', 500000, 94 + n) from unnest(array[21, 22, 23, 25]) n;
select pg_temp.at('2027-03-10 09:00+00');
select pg_temp.tick(25, '2027-03-10');
select results_eq($$ select status::text, trial_ends_at, free_waits from pg_temp.sub(25) $$, $$ select 'trialing', pg_temp.lock('2027-03-19'), false $$,
  'refunded, then a first check-in on day 9, before the days run out: 10 free days');
select pg_temp.at('2027-03-14 09:00+00');
select pg_temp.tick(21, '2027-03-14');
select results_eq($$ select status::text, trial_ends_at, current_period_end, free_waits from pg_temp.sub(21) $$, $$ select 'trialing', pg_temp.lock('2027-03-23'), null::timestamptz, false $$,
  'refunded, then a first check-in after the days had run out: still 10 free days from it');
select pg_temp.at('2027-03-16 09:00+00');
select public.apply_payment_reversal((select reference from public.payments where user_id = pg_temp.u(24)), 'refund', 500000, 118);

select pg_temp.at('2027-03-20 09:00+00');
select pg_temp.tick(17, '2027-03-20');
select is(pg_temp.period(17), pg_temp.month('2027-03-29'), 'a first check-in once the paid month has begun still gives the 10 days, and the whole month after them');
select is((pg_temp.sub(17)).status::text, 'active', 'and they are never out of the group in between');
update public.subscriptions set status = 'blocked', grace_ends_at = '2027-03-16 09:00+00' where user_id = pg_temp.u(22);
select pg_temp.checkout(22);
select pg_temp.tick(22, '2027-03-20');
select results_eq($$ select status::text, trial_ends_at, grace_ends_at from pg_temp.sub(22) $$, $$ select 'trialing', pg_temp.lock('2027-03-29'), null::timestamptz $$,
  'and when their membership had already been blocked, or a new payment is open');
select pg_temp.tick(n, '2027-03-20') from unnest(array[24, 26]) n;
select results_eq($$ select status::text, trial_ends_at, grace_ends_at from pg_temp.sub(24) $$, $$ select 'trialing', pg_temp.lock('2027-03-29'), null::timestamptz $$,
  'and when the refund came on day 15, after the days had run out');
select results_eq($$ select status::text, trial_ends_at from pg_temp.sub(26) $$, $$ select 'trialing', pg_temp.lock('2027-03-29') $$, 'the same as someone who never paid');
select pg_temp.settle((select reference from public.payments where user_id = pg_temp.u(22) and status = 'pending'));
select is(pg_temp.period(22), pg_temp.month('2027-03-29'), 'paying again then starts the month after them');
select pg_temp.pay(23);
select pg_temp.tick(23, '2027-03-20');
select is((pg_temp.sub(23)).status::text, 'active', 'refunded, then paid again before the first check-in: active');
select cmp_ok((pg_temp.sub(23)).current_period_end, '>=', '2027-04-20 09:00+00'::timestamptz, 'with at least the whole month they paid for');

select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.u(0), 'role', 'authenticated', 'aal', 'aal2')::text, true);
select public.admin_mark_membership_paid(pg_temp.sp(), pg_temp.u(18), 'transfer-fd-18', 500000);
select is(pg_temp.period(18), pg_temp.month('2027-03-29'), 'a transfer the owner records before the first check-in keeps them too');
insert into migration.id_map (old_table, old_id, new_id) values ('users', 'fd-19', pg_temp.u(19));
select pg_temp.pay(19);
select is(pg_temp.period(19), array['2027-03-20 09:00+00', '2027-04-20 09:00+00', '2027-04-20 09:00+00']::timestamptz[], 'someone moved here from before gets no free days, as at a check-in');

select pg_temp.at('2027-04-10 09:00+00');
select pg_temp.pay(20);
select pg_temp.at('2027-04-20 09:00+00');
select pg_temp.tick(20, '2027-04-20');
select is(pg_temp.period(20), (select array[d[2], d[2] + interval '1 month', d[2] + interval '1 month'] from pg_temp.month('2027-03-11') d), 'a first check-in in the second paid month changes no date');

-- A renewal ----------------------------------------------------------------------------------------------------------
select pg_temp.at('2027-04-08 09:00+00');
select pg_temp.pay(1);
select is(pg_temp.period(1), (select array[ends + interval '1 month', ends + interval '2 months', ends + interval '2 months'] from e), 'a renewal paid early follows on from the month before');
select is((private.exit_quote(pg_temp.sp(), pg_temp.u(1)) ->> 'in_trial')::boolean, false, 'and paying a month ahead isn''t a free trial');
select is((private.exit_quote(pg_temp.sp(), pg_temp.u(1)) ->> 'days_remaining')::integer, (date '2027-05-11' - date '2027-04-08'), 'so leaving counts every day left');

-- Nobody can call or read what is private ------------------------------------------------------------------------------------------
select ok(not has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute'), f || ' is private')
  from unnest(array['private.trial_end(public.subscriptions)', 'private.refund_returns_trial()', 'private.exit_quote(uuid, uuid)', 'private.newcomer_free_until(uuid, uuid)', 'private.start_kept_free_days(uuid, uuid, date)']) f;
select * from finish();
rollback;
