-- PAY-04: renewals. Done when: a staging run covers success, failure then success, and pause.
-- u1 pays by card (reminded, charged, refused, retried, then paid); u2 paid by transfer (renew
-- link, grace, then blocked: ticking stops); u3 is paused (never charged). Own rows only (F-09).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(14);
-- The restore test runs this on a copy of a live group too: other people's renewals mustn't be claimed first. Rolls back.
update public.subscriptions set next_charge_at = null where next_charge_at is not null;

insert into auth.users (id, email) values
  ('f4000000-0000-4000-8000-0000000000e1', 'p4-u1@example.test'),
  ('f4000000-0000-4000-8000-0000000000e2', 'p4-u2@example.test'),
  ('f4000000-0000-4000-8000-0000000000e3', 'p4-u3@example.test');
insert into public.spaces (id, slug, name) values ('f4000000-0000-4000-8000-0000000000a1', 'p4-renew', 'Renew');
insert into public.space_settings (space_id) values ('f4000000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id)
select 'f4000000-0000-4000-8000-0000000000a1', u
  from unnest(array['f4000000-0000-4000-8000-0000000000e1', 'f4000000-0000-4000-8000-0000000000e2', 'f4000000-0000-4000-8000-0000000000e3']::uuid[]) u;
insert into public.member_plans (id, space_id, name, amount_kobo) values
  ('f4000000-0000-4000-8000-0000000000b1', 'f4000000-0000-4000-8000-0000000000a1', 'Monthly', 500000);
insert into public.billing_customers (id, space_id, user_id, email) values
  ('f4000000-0000-4000-8000-0000000000c1', 'f4000000-0000-4000-8000-0000000000a1', 'f4000000-0000-4000-8000-0000000000e1', 'p4-u1@example.test'),
  ('f4000000-0000-4000-8000-0000000000c2', 'f4000000-0000-4000-8000-0000000000a1', 'f4000000-0000-4000-8000-0000000000e2', 'p4-u2@example.test');
insert into public.payment_methods (id, space_id, customer_id, authorization_code, reusable, is_default, last4) values
  ('f4000000-0000-4000-8000-0000000000d1', 'f4000000-0000-4000-8000-0000000000a1', 'f4000000-0000-4000-8000-0000000000c1', 'AUTH_p4test', true, true, '4081');
insert into public.subscriptions (id, space_id, user_id, plan_id, payment_method_id, status, current_period_start, current_period_end, next_charge_at) values
  ('f4000000-0000-4000-8000-0000000000f1', 'f4000000-0000-4000-8000-0000000000a1', 'f4000000-0000-4000-8000-0000000000e1', 'f4000000-0000-4000-8000-0000000000b1',
   'f4000000-0000-4000-8000-0000000000d1', 'active', '2027-02-10 10:00+00', '2027-03-10 10:00+00', '2027-03-10 10:00+00'),
  ('f4000000-0000-4000-8000-0000000000f2', 'f4000000-0000-4000-8000-0000000000a1', 'f4000000-0000-4000-8000-0000000000e2', 'f4000000-0000-4000-8000-0000000000b1',
   null, 'active', '2027-02-10 10:00+00', '2027-03-10 10:00+00', '2027-03-10 10:00+00'),
  ('f4000000-0000-4000-8000-0000000000f3', 'f4000000-0000-4000-8000-0000000000a1', 'f4000000-0000-4000-8000-0000000000e3', 'f4000000-0000-4000-8000-0000000000b1',
   null, 'paused', '2027-02-10 10:00+00', '2027-03-10 10:00+00', '2027-03-10 10:00+00');

create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.claim() returns setof text language sql as $$
  select reference from public.claim_renewals(20) where subscription_id in
    ('f4000000-0000-4000-8000-0000000000f1', 'f4000000-0000-4000-8000-0000000000f2', 'f4000000-0000-4000-8000-0000000000f3')
$$;

-- The day before: a reminder.
select pg_temp.at('2027-03-09 09:00+00');
select private.renewal_reminders();
select is((select count(*)::int from public.notifications where user_id = 'f4000000-0000-4000-8000-0000000000e1' and dedupe_key like 'renewal-reminder:%'), 1,
  'the day before, a reminder');

-- The day: u1's card is charged; u2 (no card) gets the renew link; u3 (paused) nothing.
select pg_temp.at('2027-03-10 10:30+00');
create temp table c1 as select pg_temp.claim() as ref;
select is((select count(*)::int from c1), 1, 'one charge due: the card payer (not the transfer payer, not the paused member)');
select is((select status::text from public.payments where reference = (select ref from c1)), 'pending', 'with a pending payment and our reference');
select is((select count(*)::int from pg_temp.claim()), 0, 'not claimed twice while it''s pending');
select results_eq($$ select status::text, (select count(*)::int from public.notifications where user_id = 'f4000000-0000-4000-8000-0000000000e2' and dedupe_key like 'renew-link:%')
                      from public.subscriptions where id = 'f4000000-0000-4000-8000-0000000000f2' $$,
  $$ values ('past_due', 1) $$, 'the transfer payer gets the renew link and is past due');
select is((select status::text from public.subscriptions where id = 'f4000000-0000-4000-8000-0000000000f3'), 'paused', 'the paused member is never charged');

-- Refused, retried on day 1, refused again, then paid on day 3.
select public.renewal_failed((select ref from c1), 'Insufficient Funds');
select results_eq($$ select status::text, failed_attempts::int, grace_ends_at, next_charge_at from public.subscriptions where id = 'f4000000-0000-4000-8000-0000000000f1' $$,
  $$ values ('past_due', 1, '2027-03-15 22:00+00'::timestamptz, '2027-03-11 10:00+00'::timestamptz) $$,
  'refused: past due until 11pm on the 5th day after the due date (FEE-DEADLINE), next try on day 1');
select pg_temp.at('2027-03-11 10:30+00');
select public.renewal_failed((select r from pg_temp.claim() r), 'Insufficient Funds');
select is((select next_charge_at from public.subscriptions where id = 'f4000000-0000-4000-8000-0000000000f1'), '2027-03-13 10:00+00'::timestamptz,
  'refused again: the last try is on day 3');
select pg_temp.at('2027-03-13 10:30+00');
create temp table c3 as select pg_temp.claim() as ref;
select is(public.apply_payment_success((select ref from c3), jsonb_build_object('status', 'success', 'amount', 500000, 'currency', 'NGN',
  'channel', 'card', 'paid_at', '2027-03-13T10:31:00Z', 'id', 4400000001)), 'applied', 'day 3: the charge goes through (the verified webhook applies it)');
select results_eq($$ select status::text, failed_attempts::int, grace_ends_at, current_period_end from public.subscriptions where id = 'f4000000-0000-4000-8000-0000000000f1' $$,
  $$ values ('active', 0, null::timestamptz, '2027-04-10 10:00+00'::timestamptz) $$, 'active again for a month from the date it was due (SAME-DATE), grace cleared');

-- The transfer payer doesn't pay: from day 5 ticking is blocked, and the status follows.
select is((select count(*)::int from private.overdue_items('f4000000-0000-4000-8000-0000000000a1', 'f4000000-0000-4000-8000-0000000000e2', '2027-03-15 22:00+00')), 0,
  'nothing overdue during the grace, up to its last day''s close (FEE-DEADLINE)');
select is((select count(*)::int from private.overdue_items('f4000000-0000-4000-8000-0000000000a1', 'f4000000-0000-4000-8000-0000000000e2', '2027-03-15 22:01+00')), 1,
  'after the 5th day''s close the fee is overdue, so ticking is blocked and a day blocked at its lock is missed');
select pg_temp.at('2027-03-15 22:01+00');
select private.block_lapsed_memberships();
select is((select status::text from public.subscriptions where id = 'f4000000-0000-4000-8000-0000000000f2'), 'blocked', 'and the membership shows as blocked');

-- Only the Worker.
select set_config('request.jwt.claims', json_build_object('sub', 'f4000000-0000-4000-8000-0000000000e1', 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok($$ select * from public.claim_renewals(5) $$, '42501', null, 'members can''t claim renewals');
reset role;

select * from finish();
rollback;
