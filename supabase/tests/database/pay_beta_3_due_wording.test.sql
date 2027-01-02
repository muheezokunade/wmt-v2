-- PAY-BETA-3 (Reviewer, 19 Dec): a member with no saved card (moved from the old app, or pays by transfer) whose month
-- ends is told plainly that her membership is due, how much, and how long she has: one notification. Before this she got
-- "Time to renew your membership" and, in the same minute, "Your membership payment didn't go through", which is wrong
-- when nothing was ever charged. A refused card keeps "didn't go through". Synthetic data; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(9);
-- The restore test runs this on a copy of a live group too: other people's renewals mustn't be claimed first. Rolls back.
update public.subscriptions set next_charge_at = null where next_charge_at is not null;

insert into auth.users (id, email) values
  ('93c00000-0000-4000-8000-0000000000e1', 'pb3-nocard@example.test'),
  ('93c00000-0000-4000-8000-0000000000e2', 'pb3-card@example.test');
update public.profiles set time_zone = 'Africa/Lagos' where id::text like '93c00000-%';
insert into public.spaces (id, slug, name) values ('93c00000-0000-4000-8000-0000000000a1', 'pb3-due', 'PAY-BETA-3, disposable');
insert into public.memberships (space_id, user_id)
select '93c00000-0000-4000-8000-0000000000a1', u
  from unnest(array['93c00000-0000-4000-8000-0000000000e1', '93c00000-0000-4000-8000-0000000000e2']::uuid[]) u;
insert into public.member_plans (id, space_id, name, amount_kobo) values
  ('93c00000-0000-4000-8000-0000000000b1', '93c00000-0000-4000-8000-0000000000a1', 'Monthly', 500000);
insert into public.billing_customers (id, space_id, user_id, email) values
  ('93c00000-0000-4000-8000-0000000000c2', '93c00000-0000-4000-8000-0000000000a1', '93c00000-0000-4000-8000-0000000000e2', 'pb3-card@example.test');
insert into public.payment_methods (id, space_id, customer_id, authorization_code, reusable, is_default, last4) values
  ('93c00000-0000-4000-8000-0000000000d2', '93c00000-0000-4000-8000-0000000000a1', '93c00000-0000-4000-8000-0000000000c2', 'AUTH_pb3', true, true, '4081');
insert into public.subscriptions (id, space_id, user_id, plan_id, payment_method_id, status, current_period_start, current_period_end, next_charge_at) values
  ('93c00000-0000-4000-8000-0000000000f1', '93c00000-0000-4000-8000-0000000000a1', '93c00000-0000-4000-8000-0000000000e1',
   '93c00000-0000-4000-8000-0000000000b1', null, 'active', '2027-02-10 10:00+00', '2027-03-10 10:00+00', '2027-03-10 10:00+00'),
  ('93c00000-0000-4000-8000-0000000000f2', '93c00000-0000-4000-8000-0000000000a1', '93c00000-0000-4000-8000-0000000000e2',
   '93c00000-0000-4000-8000-0000000000b1', '93c00000-0000-4000-8000-0000000000d2', 'active', '2027-02-10 10:00+00', '2027-03-10 10:00+00', '2027-03-10 10:00+00');

create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.notes(p_user text) returns text language sql as $$
  select coalesce(string_agg(title || ' | ' || body, ' || ' order by created_at, title), 'none') from public.notifications
   where user_id = p_user::uuid and (dedupe_key like 'renew-link:%' or dedupe_key like 'renewal-failed:%') $$;
create function pg_temp.claim() returns setof text language sql as $$
  select reference from public.claim_renewals(20) where subscription_id in
    ('93c00000-0000-4000-8000-0000000000f1', '93c00000-0000-4000-8000-0000000000f2') $$;

-- The day her month ends.
select pg_temp.at('2027-03-10 10:30+00');
create temp table c1 as select pg_temp.claim() as ref;
select is((select count(*)::int from c1), 1, 'PAY-BETA-3: only the card payer is charged');
select is((select count(*)::int from public.notifications where user_id = '93c00000-0000-4000-8000-0000000000e1'
            and (dedupe_key like 'renew-link:%' or dedupe_key like 'renewal-failed:%')), 1,
  'PAY-BETA-3: the member with no card gets one notification, not two');
select is(pg_temp.notes('93c00000-0000-4000-8000-0000000000e1'),
  'Your membership is due today | ₦5,000 keeps the platform and community running. Pay from Membership by 11pm on Monday 15 March to keep ticking.',
  'PAY-BETA-3: it says she is due, how much, and until when (FEE-DEADLINE)');
select ok(pg_temp.notes('93c00000-0000-4000-8000-0000000000e1') not like '%didn''t go through%',
  'PAY-BETA-3: never "didn''t go through" when nothing was charged');
select is((select status::text || '/' || grace_ends_at::text from public.subscriptions where id = '93c00000-0000-4000-8000-0000000000f1'),
  'past_due/' || '2027-03-15 22:00:00+00'::timestamptz::text, 'PAY-BETA-3: until 11pm on the 5th day (FEE-DEADLINE)');
select is((select (details ->> 'reason') from public.audit_log where target_id = '93c00000-0000-4000-8000-0000000000f1'
            and action = 'subscription.renewal_missed'), 'no reusable card: renew link sent', 'PAY-BETA-3: still audited as before');

-- The retries on day 1 and day 3 send nothing more.
select pg_temp.at('2027-03-11 10:30+00');
select count(*) from pg_temp.claim();
select pg_temp.at('2027-03-13 10:30+00');
select count(*) from pg_temp.claim();
select is((select count(*)::int from public.notifications where user_id = '93c00000-0000-4000-8000-0000000000e1'
            and (dedupe_key like 'renew-link:%' or dedupe_key like 'renewal-failed:%')), 1,
  'PAY-BETA-3: days 1 and 3 add no second notice');

-- A refused card keeps its wording.
select public.renewal_failed((select ref from c1), 'Insufficient Funds');
select is(pg_temp.notes('93c00000-0000-4000-8000-0000000000e2'),
  'This month''s ₦5,000 didn''t go through | Renew from Membership by 11pm on Monday 15 March to keep ticking.',
  'PAY-BETA-3: a refused card still says the payment didn''t go through');
select is((select status::text from public.subscriptions where id = '93c00000-0000-4000-8000-0000000000f2'), 'past_due',
  'PAY-BETA-3: and she is past due as before');

select * from finish();
rollback;
