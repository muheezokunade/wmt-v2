-- CLOSED-GROUP (#27, Claude 7's find, 22 Dec): claim_renewals charged members of a group that was closed (archived) or
-- paused (suspended), because it only looked at the subscription. Now only an open group's members are renewed: no card
-- is charged and no "membership is due" is sent while it is closed, nobody there is reminded the day before, the payments
-- alert doesn't count them as waiting, and renewals carry on when it opens again.
-- Synthetic rows only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(11);
-- The restore test runs this on a copy of a live group too: other people's renewals mustn't be claimed first. Rolls back.
update public.subscriptions set next_charge_at = null where next_charge_at is not null;

insert into auth.users (id, email) values
  ('c6000000-0000-4000-8000-0000000000e1', 'cg-open-card@example.test'),
  ('c6000000-0000-4000-8000-0000000000e2', 'cg-closed-card@example.test'),
  ('c6000000-0000-4000-8000-0000000000e3', 'cg-closed-transfer@example.test'),
  ('c6000000-0000-4000-8000-0000000000e4', 'cg-paused-card@example.test');
insert into public.spaces (id, slug, name) values
  ('c6000000-0000-4000-8000-0000000000a1', 'cg-open', 'Open group'),
  ('c6000000-0000-4000-8000-0000000000a2', 'cg-closed', 'Closed group'),
  ('c6000000-0000-4000-8000-0000000000a3', 'cg-paused', 'Paused group');
insert into public.space_settings (space_id)
select unnest(array['c6000000-0000-4000-8000-0000000000a1', 'c6000000-0000-4000-8000-0000000000a2', 'c6000000-0000-4000-8000-0000000000a3']::uuid[]);
insert into public.memberships (space_id, user_id) values
  ('c6000000-0000-4000-8000-0000000000a1', 'c6000000-0000-4000-8000-0000000000e1'),
  ('c6000000-0000-4000-8000-0000000000a2', 'c6000000-0000-4000-8000-0000000000e2'),
  ('c6000000-0000-4000-8000-0000000000a2', 'c6000000-0000-4000-8000-0000000000e3'),
  ('c6000000-0000-4000-8000-0000000000a3', 'c6000000-0000-4000-8000-0000000000e4');
insert into public.member_plans (id, space_id, name, amount_kobo) values
  ('c6000000-0000-4000-8000-0000000000b1', 'c6000000-0000-4000-8000-0000000000a1', 'Monthly', 500000),
  ('c6000000-0000-4000-8000-0000000000b2', 'c6000000-0000-4000-8000-0000000000a2', 'Monthly', 500000),
  ('c6000000-0000-4000-8000-0000000000b3', 'c6000000-0000-4000-8000-0000000000a3', 'Monthly', 500000);
insert into public.billing_customers (id, space_id, user_id, email) values
  ('c6000000-0000-4000-8000-0000000000c1', 'c6000000-0000-4000-8000-0000000000a1', 'c6000000-0000-4000-8000-0000000000e1', 'cg-open-card@example.test'),
  ('c6000000-0000-4000-8000-0000000000c2', 'c6000000-0000-4000-8000-0000000000a2', 'c6000000-0000-4000-8000-0000000000e2', 'cg-closed-card@example.test'),
  ('c6000000-0000-4000-8000-0000000000c4', 'c6000000-0000-4000-8000-0000000000a3', 'c6000000-0000-4000-8000-0000000000e4', 'cg-paused-card@example.test');
insert into public.payment_methods (id, space_id, customer_id, authorization_code, reusable, is_default, last4) values
  ('c6000000-0000-4000-8000-0000000000d1', 'c6000000-0000-4000-8000-0000000000a1', 'c6000000-0000-4000-8000-0000000000c1', 'AUTH_cg1', true, true, '4081'),
  ('c6000000-0000-4000-8000-0000000000d2', 'c6000000-0000-4000-8000-0000000000a2', 'c6000000-0000-4000-8000-0000000000c2', 'AUTH_cg2', true, true, '4081'),
  ('c6000000-0000-4000-8000-0000000000d4', 'c6000000-0000-4000-8000-0000000000a3', 'c6000000-0000-4000-8000-0000000000c4', 'AUTH_cg4', true, true, '4081');
insert into public.subscriptions (id, space_id, user_id, plan_id, payment_method_id, status, current_period_start, current_period_end, next_charge_at) values
  ('c6000000-0000-4000-8000-0000000000f1', 'c6000000-0000-4000-8000-0000000000a1', 'c6000000-0000-4000-8000-0000000000e1', 'c6000000-0000-4000-8000-0000000000b1',
   'c6000000-0000-4000-8000-0000000000d1', 'active', '2027-02-10 10:00+00', '2027-03-10 10:00+00', '2027-03-10 10:00+00'),
  ('c6000000-0000-4000-8000-0000000000f2', 'c6000000-0000-4000-8000-0000000000a2', 'c6000000-0000-4000-8000-0000000000e2', 'c6000000-0000-4000-8000-0000000000b2',
   'c6000000-0000-4000-8000-0000000000d2', 'active', '2027-02-10 10:00+00', '2027-03-10 10:00+00', '2027-03-10 10:00+00'),
  ('c6000000-0000-4000-8000-0000000000f3', 'c6000000-0000-4000-8000-0000000000a2', 'c6000000-0000-4000-8000-0000000000e3', 'c6000000-0000-4000-8000-0000000000b2',
   null, 'active', '2027-02-10 10:00+00', '2027-03-10 10:00+00', '2027-03-10 10:00+00'),
  ('c6000000-0000-4000-8000-0000000000f4', 'c6000000-0000-4000-8000-0000000000a3', 'c6000000-0000-4000-8000-0000000000e4', 'c6000000-0000-4000-8000-0000000000b3',
   'c6000000-0000-4000-8000-0000000000d4', 'active', '2027-02-10 10:00+00', '2027-03-10 10:00+00', '2027-03-10 10:00+00');
-- Closed and paused after the members paid (no screen does this yet; an operator could).
update public.spaces set status = 'archived' where id = 'c6000000-0000-4000-8000-0000000000a2';
update public.spaces set status = 'suspended' where id = 'c6000000-0000-4000-8000-0000000000a3';

create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create temp table claimed (subscription_id uuid);
create function pg_temp.claim() returns void language sql as $$
  insert into claimed select subscription_id from public.claim_renewals(50)
   where subscription_id::text like 'c6000000-%' $$;

-- The day before: only the open group's member is told "from your card".
select pg_temp.at('2027-03-09 10:00+00');
select private.renewal_reminders();
select is((select count(*)::int from public.notifications where user_id = 'c6000000-0000-4000-8000-0000000000e1' and dedupe_key like 'renewal-reminder:%'), 1,
  'CLOSED-GROUP: the day before, an open group''s member is reminded, as before');
select is((select count(*)::int from public.notifications where user_id in ('c6000000-0000-4000-8000-0000000000e2', 'c6000000-0000-4000-8000-0000000000e4')
            and dedupe_key like 'renewal-reminder:%'), 0, 'CLOSED-GROUP: a closed or paused group''s member isn''t');

-- The renewal day.
select pg_temp.at('2027-03-10 10:30+00');
select pg_temp.claim();
select ok(exists (select 1 from claimed where subscription_id = 'c6000000-0000-4000-8000-0000000000f1'), 'CLOSED-GROUP: an open group''s card payer is charged, as before');
select ok(not exists (select 1 from claimed where subscription_id = 'c6000000-0000-4000-8000-0000000000f2'), 'CLOSED-GROUP: a closed group''s card payer is not charged');
select ok(not exists (select 1 from public.payments where user_id = 'c6000000-0000-4000-8000-0000000000e2' and kind = 'membership'), 'CLOSED-GROUP: and no payment is started for them');
select is((select count(*)::int from public.notifications where user_id = 'c6000000-0000-4000-8000-0000000000e3' and dedupe_key like 'renew-link:%'), 0,
  'CLOSED-GROUP: a closed group''s transfer payer isn''t told the membership is due');
select is((select status::text from public.subscriptions where id = 'c6000000-0000-4000-8000-0000000000f3'), 'active', 'CLOSED-GROUP: nor made past due');
select ok(not exists (select 1 from claimed where subscription_id = 'c6000000-0000-4000-8000-0000000000f4'), 'CLOSED-GROUP: a paused group''s card payer is not charged either');

-- The payments alert: a closed or paused group's members, however long overdue, are not "waiting" (other rows in a copy
-- of staging may be, so this only checks that ours are not the oldest).
update public.subscriptions set next_charge_at = '2001-01-01 00:00+00'
 where id in ('c6000000-0000-4000-8000-0000000000f2', 'c6000000-0000-4000-8000-0000000000f3', 'c6000000-0000-4000-8000-0000000000f4');
select ok(coalesce(public.payment_queue_age('renewals'), 0) < extract(epoch from private.rules_now() - timestamptz '2001-01-01 00:00+00') - 86400,
  'CLOSED-GROUP: the payments alert doesn''t count a closed group''s members as waiting');
update public.subscriptions set next_charge_at = '2027-03-10 10:00+00'
 where id in ('c6000000-0000-4000-8000-0000000000f2', 'c6000000-0000-4000-8000-0000000000f3', 'c6000000-0000-4000-8000-0000000000f4');

-- Opened again: renewals carry on.
update public.spaces set status = 'active' where id = 'c6000000-0000-4000-8000-0000000000a2';
select pg_temp.at('2027-03-10 11:30+00');
select pg_temp.claim();
select ok(exists (select 1 from claimed where subscription_id = 'c6000000-0000-4000-8000-0000000000f2'), 'CLOSED-GROUP: once it''s open again, the card payer is renewed');
select is((select count(*)::int from claimed where subscription_id = 'c6000000-0000-4000-8000-0000000000f1'), 1, 'CLOSED-GROUP: and the open group''s member isn''t charged twice');

select * from finish();
rollback;
