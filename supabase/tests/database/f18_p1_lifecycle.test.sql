-- F-18 payment paths, group 5: trial, checkout, renewal, pause, blocking, cancel and exit, from the
-- request to the rows. One synthetic member (A) goes through the whole lifecycle; O owns the Space,
-- D is an admin, X belongs to another Space. Payment provider calls are replaced by the verified
-- payload the payments Worker passes on (Paystack test mode is Claude 2's staging proof).
-- Locking needs two real sessions: supabase/tests/f18_coin_paths_local.sh p1. Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(42);
-- The restore test runs this on a copy of a live group too: other people's renewals mustn't be claimed first. Rolls back.
update public.subscriptions set next_charge_at = null where next_charge_at is not null;
create or replace function private.pause_fee_rule_from() returns date language sql immutable set search_path = '' as $r$ select date '2000-01-01' $r$;  -- PAUSE-FEE: made from the start date on: a pause doesn't move a fee date

insert into auth.users (id, email) values
  ('f1891000-0000-4000-8000-0000000000a1', 'f18-p1-a@example.test'),
  ('f1891000-0000-4000-8000-0000000000d1', 'f18-p1-admin@example.test'),
  ('f1891000-0000-4000-8000-0000000000e1', 'f18-p1-owner@example.test'),
  ('f1891000-0000-4000-8000-0000000000c1', 'f18-p1-outsider@example.test');
update public.profiles set time_zone = 'UTC' where id::text like 'f1891000-%';
insert into public.spaces (id, slug, name) values
  ('f1891000-0000-4000-8000-000000000001', 'f18-p1', 'F18 payments 1, disposable'),
  ('f1891000-0000-4000-8000-000000000009', 'f18-p1-other', 'F18 other, disposable');
insert into public.space_settings (space_id, miss_reflection_note, miss_buddy_note, blocked_day_is_missed)
values ('f1891000-0000-4000-8000-000000000001', false, false, false)
on conflict (space_id) do update set miss_reflection_note = false, miss_buddy_note = false, blocked_day_is_missed = false;
insert into public.memberships (space_id, user_id, created_at, role) values
  ('f1891000-0000-4000-8000-000000000001', 'f1891000-0000-4000-8000-0000000000a1', '2027-03-01', 'member'),
  ('f1891000-0000-4000-8000-000000000001', 'f1891000-0000-4000-8000-0000000000d1', '2027-03-01', 'admin'),
  ('f1891000-0000-4000-8000-000000000001', 'f1891000-0000-4000-8000-0000000000e1', '2027-03-01', 'owner'),
  ('f1891000-0000-4000-8000-000000000009', 'f1891000-0000-4000-8000-0000000000c1', '2027-03-01', 'member');
insert into public.member_plans (id, space_id, name, amount_kobo, trial_days, active) values
  ('f1891000-0000-4000-8000-000000000002', 'f1891000-0000-4000-8000-000000000001', 'Monthly', 500000, 10, true);
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select ('f1891000-0000-4000-8000-0000000000f' || n)::uuid, 'f1891000-0000-4000-8000-000000000001', u::uuid, '2027-03-01', 'faith', 'F18 goal', 30, 'days'
  from (values (1, 'f1891000-0000-4000-8000-0000000000a1'), (2, 'f1891000-0000-4000-8000-0000000000d1')) v(n, u);
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from)
select ('f1891000-0000-4000-8000-0000000000b' || n)::uuid, 'f1891000-0000-4000-8000-000000000001', u::uuid, ('f1891000-0000-4000-8000-0000000000f' || n)::uuid, 'F18 action', '2027-03-01'
  from (values (1, 'f1891000-0000-4000-8000-0000000000a1'), (2, 'f1891000-0000-4000-8000-0000000000d1')) v(n, u);

create function pg_temp.as_user(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.tick(p_user text, p_task text, p_day text, p_at text) returns void language plpgsql as $$
begin
  perform set_config('wmt.test_now', p_at, true);
  perform pg_temp.as_user(p_user);
  perform public.set_task_done(p_task::uuid, p_day::date, true, gen_random_uuid());
  reset role;
end $$;
create function pg_temp.sub() returns public.subscriptions language sql as $$
  select * from public.subscriptions where space_id = 'f1891000-0000-4000-8000-000000000001'
     and user_id = 'f1891000-0000-4000-8000-0000000000a1' order by created_at desc limit 1 $$;
-- Checkout as the payments Worker does it: begin, then the verified Paystack result.
create function pg_temp.pay(p_paid_at text) returns text language plpgsql as $$
declare j jsonb;
begin
  j := public.begin_membership_payment('f1891000-0000-4000-8000-000000000001', 'f1891000-0000-4000-8000-0000000000a1', 'f18-p1-a@example.test');
  return public.apply_payment_success(j ->> 'reference', jsonb_build_object('status', 'success', 'amount', 500000, 'currency', 'NGN',
    'id', 880000 + (select count(*) from public.payments where user_id = 'f1891000-0000-4000-8000-0000000000a1'),
    'paid_at', p_paid_at, 'channel', 'bank_transfer'));
end $$;
create function pg_temp.audits(p_action text) returns integer language sql as $$
  select count(*)::int from public.audit_log where space_id = 'f1891000-0000-4000-8000-000000000001' and action = p_action $$;
grant execute on all functions in schema pg_temp to authenticated;

-- ---- Authorisation
select ok(not has_function_privilege('authenticated', 'public.begin_membership_payment(uuid,uuid,text,uuid)', 'execute')
      and not has_function_privilege('authenticated', 'public.apply_payment_success(text,jsonb)', 'execute')
      and not has_function_privilege('authenticated', 'public.claim_renewals(integer)', 'execute')
      and not has_function_privilege('authenticated', 'public.renewal_failed(text,text)', 'execute')
      and not has_function_privilege('authenticated', 'public.abandon_payment(text,text)', 'execute')
      and not has_function_privilege('anon', 'public.cancel_membership(uuid,bigint)', 'execute'),
  'F18-P1 auth: only the payments Worker (service key) starts, applies, renews or abandons a payment; signed-out callers can''t cancel');
select ok(not has_function_privilege('service_role', 'private.trial_payments()', 'execute')
      and not has_function_privilege('authenticated', 'private.block_lapsed_memberships()', 'execute'),
  'F18-P1 auth: the trial and blocking jobs are the schedule''s alone');
select is((select count(*)::int from pg_class c where c.relnamespace = 'public'::regnamespace
            and c.relname in ('subscriptions', 'payments', 'invoices', 'membership_exits', 'refunds')
            and (not c.relrowsecurity or exists (select 1 from pg_policy p where p.polrelid = c.oid and p.polcmd <> 'r'))), 0,
  'F18-P1 auth: subscriptions, payments, invoices, exits and refunds have row security with read-only policies, so members can''t write them');
select throws_ok($$ select public.begin_membership_payment('f1891000-0000-4000-8000-000000000001', 'f1891000-0000-4000-8000-0000000000c1', 'x@example.test') $$,
  '42501', 'not_allowed', 'F18-P1 auth: a checkout can''t be started for someone who isn''t a member of the Space');
select throws_ok($$ select public.begin_membership_payment('f1891000-0000-4000-8000-000000000001', 'f1891000-0000-4000-8000-0000000000d1', 'x@example.test') $$,
  'P0001', 'exempt', 'F18-P1 auth: owners and admins never pay a membership fee (Dec-46)');

-- ---- Trial: A's first tick starts it; the admin's tick doesn't.
select pg_temp.tick('f1891000-0000-4000-8000-0000000000a1', 'f1891000-0000-4000-8000-0000000000b1', '2027-03-01', '2027-03-01 09:00+00');
select pg_temp.tick('f1891000-0000-4000-8000-0000000000d1', 'f1891000-0000-4000-8000-0000000000b2', '2027-03-01', '2027-03-01 09:00+00');
select is((pg_temp.sub()).status::text || ' until ' || to_char((pg_temp.sub()).trial_ends_at at time zone 'UTC', 'DD Mon HH24:MI'),
  'trialing until 10 Mar 23:00', 'F18-P1 trial: A''s first tick starts a 10-day trial, ending at her 10th day''s lock');
select is((select count(*)::int from public.subscriptions where user_id = 'f1891000-0000-4000-8000-0000000000d1'), 0, 'F18-P1 trial: an admin''s tick starts none');
select pg_temp.tick('f1891000-0000-4000-8000-0000000000a1', 'f1891000-0000-4000-8000-0000000000b1', '2027-03-02', '2027-03-02 09:00+00');
select is((select count(*)::int from public.subscriptions where user_id = 'f1891000-0000-4000-8000-0000000000a1'), 1,
  'F18-P1 repeats: later ticks start no second trial');
select is(pg_temp.audits('subscription.trial_started'), 1, 'F18-P1 audit: the trial start is audited once');

-- Three days before the end, one reminder; at the end, past due with 5 days' grace.
select set_config('wmt.test_now', '2027-03-08 09:00+00', true) is null;
select private.trial_payments(); select private.trial_payments();
select is((select count(*)::int from public.notifications where user_id = 'f1891000-0000-4000-8000-0000000000a1' and dedupe_key like 'trial-pay:%'), 1,
  'F18-P1 trial: one "trial ends" reminder, however often the job runs');
select set_config('wmt.test_now', '2027-03-11 09:00+00', true) is null;
-- The job counts every Space's trials (a restored staging copy has others), so check hers.
create temp table f18_trial_run as select private.trial_payments() as n;
select is((select n from f18_trial_run) >= 1 and (pg_temp.sub()).status::text = 'past_due', true, 'F18-P1 trial: at its end the trial is ended');
select is(private.trial_payments(), 0, 'F18-P1 repeats: running the job again ends nothing more');
select is((pg_temp.sub()).status::text || ', grace to ' || to_char((pg_temp.sub()).grace_ends_at at time zone 'UTC', 'DD Mon HH24:MI'),
  'past_due, grace to 15 Mar 23:00', 'F18-P1 trial: past due, with 5 days'' grace from the trial''s end');
select is(pg_temp.audits('subscription.trial_ended'), 1, 'F18-P1 audit: the trial''s end is audited once');

-- ---- Checkout and payment
select is(pg_temp.pay('2027-03-11 09:05+00'), 'applied', 'F18-P1 checkout: A pays; the verified payment is applied');
select is((pg_temp.sub()).status::text || ' ' || to_char((pg_temp.sub()).current_period_start at time zone 'UTC', 'DD Mon') || '-' ||
          to_char((pg_temp.sub()).current_period_end at time zone 'UTC', 'DD Mon'), 'active 11 Mar-11 Apr',
  'F18-P1 checkout: active for one month from the payment');
select is((select reference from public.payments where user_id = 'f1891000-0000-4000-8000-0000000000a1' and status = 'success'),
          (select details ->> 'reference' from public.audit_log where action = 'payment.succeeded' and space_id = 'f1891000-0000-4000-8000-000000000001'),
  'F18-P1 audit: payment.started and payment.succeeded name the same reference');
select is(public.apply_payment_success((select reference from public.payments where user_id = 'f1891000-0000-4000-8000-0000000000a1'),
            jsonb_build_object('status', 'success', 'amount', 500000, 'currency', 'NGN', 'id', 880000, 'paid_at', '2027-03-11 09:05+00')),
  'already', 'F18-P1 repeats: the same verified payment again changes nothing');
select is(to_char((pg_temp.sub()).current_period_end at time zone 'UTC', 'DD Mon'), '11 Apr', 'F18-P1 repeats: still paid to 11 Apr');
select throws_ok($$ select public.begin_membership_payment('f1891000-0000-4000-8000-000000000001', 'f1891000-0000-4000-8000-0000000000a1', 'f18-p1-a@example.test') $$,
  'P0001', 'already_paid', 'F18-P1 checkout: paid for more than a week ahead, a new checkout is refused');
-- A payload that doesn't match (wrong amount) changes nothing but is audited.
select set_config('wmt.test_now', '2027-04-06 09:00+00', true) is null;
create temp table f18_p1_wrong as select public.begin_membership_payment('f1891000-0000-4000-8000-000000000001', 'f1891000-0000-4000-8000-0000000000a1', 'f18-p1-a@example.test') j;
select is(public.apply_payment_success((select j ->> 'reference' from f18_p1_wrong),
            jsonb_build_object('status', 'success', 'amount', 50000, 'currency', 'NGN', 'id', 889999)), 'mismatch',
  'F18-P1 payment: a verified amount that doesn''t match is refused');
select is((select status::text from public.payments where reference = (select j ->> 'reference' from f18_p1_wrong)) || ', ' || pg_temp.audits('payment.mismatch'),
  'pending, 1', 'F18-P1 audit: the payment stays pending and the mismatch is audited');
select public.abandon_payment((select j ->> 'reference' from f18_p1_wrong), 'F18 synthetic: closed');
select is((select p.status::text || '/' || i.status::text from public.payments p join public.invoices i on i.id = p.invoice_id
            where p.reference = (select j ->> 'reference' from f18_p1_wrong)), 'abandoned/void', 'F18-P1 payment: an abandoned checkout voids its invoice');

-- ---- Renewal: no saved card, so a renew link and past due; then blocked after the grace.
select set_config('wmt.test_now', '2027-04-11 10:00+00', true) is null;
select is((select count(*)::int from public.claim_renewals(20) c where c.subscription_id = (pg_temp.sub()).id), 0,
  'F18-P1 renewal: no reusable card, so nothing is charged');
select is((pg_temp.sub()).status::text || ' attempt ' || (pg_temp.sub()).failed_attempts, 'past_due attempt 1',
  'F18-P1 renewal: past due, with the renew link sent');
select is((select count(*)::int from public.claim_renewals(20) c where c.subscription_id = (pg_temp.sub()).id), 0,
  'F18-P1 repeats: claiming again right away does nothing');
select is(pg_temp.audits('subscription.renewal_missed'), 1, 'F18-P1 audit: the missed renewal is audited once');
-- FEE-DEADLINE: the grace ends at the 5th day's close (11pm in her zone, UTC here).
select set_config('wmt.test_now', '2027-04-16 23:01+00', true) is null;
select private.block_lapsed_memberships();
select is((pg_temp.sub()).status::text, 'blocked', 'F18-P1 blocking: after the 5 days'' grace she''s blocked');
select is(private.block_lapsed_memberships(), 0, 'F18-P1 repeats: blocking again does nothing');
select is(pg_temp.pay('2027-04-16 23:05+00'), 'applied', 'F18-P1 blocking: she pays from Membership');
select is((pg_temp.sub()).status::text || ' to ' || to_char((pg_temp.sub()).current_period_end at time zone 'UTC', 'DD Mon') ||
          ', grace ' || coalesce((pg_temp.sub()).grace_ends_at::text, 'cleared'), 'active to 11 May, grace cleared',
  'F18-P1 blocking: paying unblocks her; less than a whole month late, the month keeps its date (SAME-DATE)');

-- ---- Pause: 7 days leave the paid period and the next charge where they are, and so does cancelling (PAUSE-FEE).
-- PAUSE-REQUEST: she asks, and the admin approves.
select pg_temp.as_user('f1891000-0000-4000-8000-0000000000a1');
select public.request_pause('f1891000-0000-4000-8000-000000000001', '2027-04-20', '2027-04-26', true, '{}', 'Away for a family emergency this week.');
select pg_temp.as_user('f1891000-0000-4000-8000-0000000000d1');
select public.decide_pause_request((select id from public.pause_requests where space_id = 'f1891000-0000-4000-8000-000000000001'), true);
reset role;
select is(to_char((pg_temp.sub()).current_period_end at time zone 'UTC', 'DD Mon'), '11 May', 'F18-P1 pause: a 7-day pause leaves the paid period at 11 May (PAUSE-FEE, on SAME-DATE''s 11 May)');
select pg_temp.as_user('f1891000-0000-4000-8000-0000000000a1');
select public.cancel_pause_request((select id from public.pause_requests where space_id = 'f1891000-0000-4000-8000-000000000001'));
reset role;
select is(to_char((pg_temp.sub()).current_period_end at time zone 'UTC', 'DD Mon') || ', ' ||
          pg_temp.audits('subscription.paused_fee_moved') || '+' || pg_temp.audits('subscription.pause_cancelled_fee_moved_back'),
  '11 May, 0+0', 'F18-P1 pause: cancelling it leaves it there too; nothing moved, and nothing is logged as moved');

-- ---- Cancel and exit (NO-EXIT-CHARGE: leaving owes nothing)
select set_config('wmt.test_now', '2027-05-06 10:00+00', true) is null;
select pg_temp.as_user('f1891000-0000-4000-8000-0000000000c1');
select throws_ok($$ select public.cancel_membership('f1891000-0000-4000-8000-000000000001', 0) $$, '42501', 'not_allowed',
  'F18-P1 auth: someone outside the Space can''t cancel anyone''s membership there');
reset role;
select pg_temp.as_user('f1891000-0000-4000-8000-0000000000a1');
select throws_ok($$ select public.cancel_membership('f1891000-0000-4000-8000-000000000001', 1) $$, 'P0001', 'quote_changed',
  'F18-P1 exit: cancelling against a quote that isn''t today''s is refused');
select is((public.cancel_membership('f1891000-0000-4000-8000-000000000001', 0) ->> 'days_remaining'), '5',
  'F18-P1 exit: 5 days left (to 11 May, SAME-DATE), nothing to pay');
select throws_ok($$ select public.cancel_membership('f1891000-0000-4000-8000-000000000001', 0) $$, 'P0001', 'nothing_to_cancel',
  'F18-P1 repeats: cancelling twice is refused');
reset role;
select is((select amount_kobo || ' kobo for ' || days_remaining || ' days, access to ' || to_char(access_until at time zone 'UTC', 'DD Mon')
             from public.membership_exits where user_id = 'f1891000-0000-4000-8000-0000000000a1'),
  '0 kobo for 5 days, access to 11 May', 'F18-P1 exit: one exit row, nothing owed, and access to the paid end');
select set_config('wmt.test_now', '2027-05-17 10:00+00', true) is null;
-- The job ends every Space's cancelled memberships (a restored staging copy has others), so check hers.
create temp table f18_end_run as select private.end_cancelled_memberships() as n;
select is((select n from f18_end_run) >= 1
          and exists (select 1 from public.subscriptions where user_id = 'f1891000-0000-4000-8000-0000000000a1' and status = 'ended'),
  true, 'F18-P1 exit: after the paid end, the membership ends');
select is(private.end_cancelled_memberships(), 0, 'F18-P1 repeats: ending again does nothing');

-- ---- Reconstruction
select is((select count(*)::int from public.payments p left join public.invoices i on i.id = p.invoice_id
            where p.space_id = 'f1891000-0000-4000-8000-000000000001'
              and ((p.status = 'success') <> (i.status = 'paid') or i.id is null or i.amount_kobo <> p.amount_kobo)), 0,
  'F18-P1 reconstruction: every payment has its invoice, paid exactly when the payment succeeded, for the same amount');
select is((select string_agg(action, ',' order by action) from public.audit_log
            where space_id = 'f1891000-0000-4000-8000-000000000001' and target_id = (pg_temp.sub()).id
              and action like 'subscription.%' and action not like '%fee_moved%'),
  'subscription.cancelled,subscription.ended,subscription.renewal_missed,subscription.trial_ended',
  'F18-P1 reconstruction: the subscription''s audit trail has one row for each change of state (the trial start is on the profile)');

select * from finish();
rollback;
