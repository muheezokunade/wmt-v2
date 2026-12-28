-- AUD2-09: a 3, 6 or 12-month plan gets a "renews in 7 days" reminder; monthly doesn't. Synthetic; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(10);

select set_config('wmt.test_now', '2027-03-10 12:00+00', true) is null;
insert into auth.users (id, email)
select ('a2090000-0000-4000-8000-0000000000' || x)::uuid, 'aud09-' || x || '@example.test'
  from unnest(array['a1', 'b1', 'c1', 'd1', 'e1', 'f1']) x;
update public.profiles set time_zone = 'Africa/Lagos' where id::text like 'a2090000-%';
insert into public.spaces (id, slug, name) values ('a2090000-0000-4000-8000-000000000001', 'aud09', 'AUD2-09, disposable');
insert into public.memberships (space_id, user_id, role)
select 'a2090000-0000-4000-8000-000000000001', id, 'member' from auth.users where id::text like 'a2090000-%';
insert into public.member_plans (id, space_id, name, amount_kobo, interval_months, active, offered) values
  ('a2090000-0000-4000-8000-000000000101', 'a2090000-0000-4000-8000-000000000001', 'Monthly', 500000, 1, true, false),
  ('a2090000-0000-4000-8000-000000000106', 'a2090000-0000-4000-8000-000000000001', '6 months', 2600000, 6, false, true),
  ('a2090000-0000-4000-8000-000000000112', 'a2090000-0000-4000-8000-000000000001', '12 months', 5000000, 12, false, true);
-- A pays by card (12 months); the others by transfer.
insert into public.billing_customers (id, space_id, user_id, email)
values ('a2090000-0000-4000-8000-0000000000a2', 'a2090000-0000-4000-8000-000000000001', 'a2090000-0000-4000-8000-0000000000a1', 'aud09-a1@example.test');
insert into public.payment_methods (id, space_id, customer_id, authorization_code, channel, last4, reusable, is_default)
values ('a2090000-0000-4000-8000-0000000000a3', 'a2090000-0000-4000-8000-000000000001', 'a2090000-0000-4000-8000-0000000000a2', 'AUTH_aud09', 'card', '4081', true, true);
insert into public.subscriptions (space_id, user_id, plan_id, next_plan_id, status, payment_method_id, cancel_at_period_end,
                                  current_period_start, current_period_end, next_charge_at) values
  -- A: 12 months by card, renewing in 7 days.
  ('a2090000-0000-4000-8000-000000000001', 'a2090000-0000-4000-8000-0000000000a1', 'a2090000-0000-4000-8000-000000000112', null, 'active',
   'a2090000-0000-4000-8000-0000000000a3', false, '2026-03-17 12:00+00', '2027-03-17 12:00+00', '2027-03-17 12:00+00'),
  -- B: monthly, in 7 days: no week's notice.
  ('a2090000-0000-4000-8000-000000000001', 'a2090000-0000-4000-8000-0000000000b1', 'a2090000-0000-4000-8000-000000000101', null, 'active',
   null, false, '2027-02-17 12:00+00', '2027-03-17 12:00+00', '2027-03-17 12:00+00'),
  -- C: 6 months by transfer, in 7 days.
  ('a2090000-0000-4000-8000-000000000001', 'a2090000-0000-4000-8000-0000000000c1', 'a2090000-0000-4000-8000-000000000106', null, 'active',
   null, false, '2026-09-17 12:00+00', '2027-03-17 12:00+00', '2027-03-17 12:00+00'),
  -- D: monthly, moving to 12 months from this renewal.
  ('a2090000-0000-4000-8000-000000000001', 'a2090000-0000-4000-8000-0000000000d1', 'a2090000-0000-4000-8000-000000000101',
   'a2090000-0000-4000-8000-000000000112', 'active', null, false, '2027-02-17 12:00+00', '2027-03-17 12:00+00', '2027-03-17 12:00+00'),
  -- E: 12 months, cancelled: nothing more is charged.
  ('a2090000-0000-4000-8000-000000000001', 'a2090000-0000-4000-8000-0000000000e1', 'a2090000-0000-4000-8000-000000000112', null, 'active',
   null, true, '2026-03-17 12:00+00', '2027-03-17 12:00+00', '2027-03-17 12:00+00'),
  -- F: 12 months, renewing in 10 days: not yet.
  ('a2090000-0000-4000-8000-000000000001', 'a2090000-0000-4000-8000-0000000000f1', 'a2090000-0000-4000-8000-000000000112', null, 'active',
   null, false, '2026-03-20 12:00+00', '2027-03-20 12:00+00', '2027-03-20 12:00+00');

create function pg_temp.week(p_user text) returns text language sql as $$
  select string_agg(title || ' | ' || body, ' || ' order by created_at) from public.notifications
   where user_id = ('a2090000-0000-4000-8000-0000000000' || p_user)::uuid and dedupe_key like 'renewal-week:%' $$;

-- long_plans off: a member already on a longer plan still renews on it, so she is told; a move isn't counted.
update public.platform_flags set enabled = false where key = 'long_plans';
select private.renewal_reminders();
select is(pg_temp.week('a1'), 'Your 12-month membership renews in 7 days | ₦50,000 from your card ending 4081 on 17 Mar. To change your card, or to cancel, open Membership.',
  'AUD2-09: a 12-month card member gets a week''s notice, with the amount, the card and the date');
select is(pg_temp.week('c1'), 'Your 6 months renew on Wednesday 17 March | Pay ₦26,000 from Membership by 11pm on Monday 22 March to keep ticking.',
  'AUD2-09: a 6-month transfer member is told to pay, by when');
select is(pg_temp.week('b1'), null, 'AUD2-09: monthly gets no week''s notice (only the day before, as today)');
select is(pg_temp.week('d1'), null, 'AUD2-09: with long plans off, a move to 12 months isn''t charged, so no week''s notice');
select is(pg_temp.week('e1'), null, 'AUD2-09: a cancelled membership isn''t told it renews');
select is(pg_temp.week('f1'), null, 'AUD2-09: 10 days ahead is too early');

-- long_plans on: the move to 12 months is what renews.
update public.platform_flags set enabled = true where key = 'long_plans';
select private.renewal_reminders();
select is(pg_temp.week('d1'), 'Your 12 months renew on Wednesday 17 March | Pay ₦50,000 from Membership by 11pm on Monday 22 March to keep ticking.',
  'AUD2-09: on, a monthly member moving to 12 months is told the 12-month price');

-- An hour later, the hourly job again: nothing twice.
select set_config('wmt.test_now', '2027-03-10 13:00+00', true) is null;
select private.renewal_reminders();
select is((select count(*)::int from public.notifications where user_id::text like 'a2090000-%' and dedupe_key like 'renewal-week:%'), 3,
  'AUD2-09: each member is told once (A, C and D)');

-- The day before, every plan still gets today's reminder.
select set_config('wmt.test_now', '2027-03-16 12:00+00', true) is null;
select private.renewal_reminders();
select is((select count(*)::int from public.notifications where user_id = 'a2090000-0000-4000-8000-0000000000a1' and dedupe_key like 'renewal-reminder:%'), 1,
  'AUD2-09: the 12-month member still gets the day-before reminder');
select is((select count(*)::int from public.notifications where user_id = 'a2090000-0000-4000-8000-0000000000b1' and dedupe_key like 'renewal-reminder:%'), 1,
  'AUD2-09: and so does monthly, as before');

select * from finish();
rollback;
