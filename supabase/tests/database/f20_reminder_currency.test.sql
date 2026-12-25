-- F-20 / F-12 (#273, #265): trial and renewal reminders for a Space that isn't WMT. On main they always
-- say "₦", and the renewal reminder's dedupe key uses a Lagos date for every Space.
--
--   Space A  Lagos (UTC+1)         NGN 5,000 plan
--   Space B  Los Angeles (UTC-8)   USD 10.50 plan
-- Synthetic rows only, rolled back at the end. No Paystack call is made.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(7);

insert into auth.users (id, email)
select ('f2030000-0000-4000-8000-0000000000' || x)::uuid, 'f20-rem-' || x || '@example.test'
  from unnest(array['a1', 'a2', 'b1', 'b2']) x;
insert into public.spaces (id, slug, name) values
  ('f2030000-0000-4000-8000-00000000000a', 'f20r-lagos', 'F20R Lagos'),
  ('f2030000-0000-4000-8000-00000000000b', 'f20r-pacific', 'F20R Pacific');
-- Settings with no fee, so no plan is made for them; the plans below are the ones each Space sells.
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone) values
  ('f2030000-0000-4000-8000-00000000000a', 'Africa/Lagos', false),
  ('f2030000-0000-4000-8000-00000000000b', 'America/Los_Angeles', false);
insert into public.member_plans (id, space_id, name, amount_kobo, currency, trial_days) values
  ('f2030000-0000-4000-8000-0000000000fa', 'f2030000-0000-4000-8000-00000000000a', 'Membership', 500000, 'NGN', 10),
  ('f2030000-0000-4000-8000-0000000000fb', 'f2030000-0000-4000-8000-00000000000b', 'Membership', 1050, 'USD', 7);
insert into public.memberships (space_id, user_id, role)
select ('f2030000-0000-4000-8000-00000000000' || left(x, 1))::uuid, ('f2030000-0000-4000-8000-0000000000' || x)::uuid, 'member'
  from unnest(array['a1', 'a2', 'b1', 'b2']) x;

create function pg_temp.sp(p text) returns uuid language sql as $$ select ('f2030000-0000-4000-8000-00000000000' || p)::uuid $$;
create function pg_temp.u(p text) returns uuid language sql as $$ select ('f2030000-0000-4000-8000-0000000000' || p)::uuid $$;
create function pg_temp.plan(p text) returns uuid language sql as $$ select ('f2030000-0000-4000-8000-0000000000f' || p)::uuid $$;

-- 1. Trial reminders: the plan's currency ---------------------------------------------------------
insert into public.subscriptions (id, space_id, user_id, plan_id, status, trial_ends_at)
values ('f2030000-0000-4000-8000-0000000005a1', pg_temp.sp('a'), pg_temp.u('a1'), pg_temp.plan('a'), 'trialing', '2027-03-12 22:00+00'),
       ('f2030000-0000-4000-8000-0000000005b1', pg_temp.sp('b'), pg_temp.u('b1'), pg_temp.plan('b'), 'trialing', '2027-03-12 06:00+00');
select set_config('wmt.test_now', '2027-03-10 12:00+00', true);
select private.trial_payments();
select results_eq(
  $$ select title, body from public.notifications where user_id = pg_temp.u('a1') and dedupe_key like 'trial-pay:%' $$,
  $$ values ('Your 10 days end Friday 12 March',
             'If WMT is working for you, stay with us: ₦5,000 a month keeps the platform and community running. Pay now, and your month starts when your 10 days end.') $$,
  'Lagos: the trial reminder reads as before, in naira');
select results_eq(
  $$ select title, body from public.notifications where user_id = pg_temp.u('b1') and dedupe_key like 'trial-pay:%' $$,
  $$ values ('Your 7 days end Thursday 11 March',
             'If WMT is working for you, stay with us: $10.50 a month keeps the platform and community running. Pay now, and your month starts when your 7 days end.') $$,
  'Los Angeles: the trial reminder names dollars and cents, and the local end date');

-- 2. Renewal reminders: the plan's currency, the member's local date in the dedupe key ------------
insert into public.subscriptions (id, space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
values ('f2030000-0000-4000-8000-0000000006a2', pg_temp.sp('a'), pg_temp.u('a2'), pg_temp.plan('a'), 'active',
        '2027-02-12 06:00+00', '2027-03-12 06:00+00', '2027-03-12 06:00+00'),
       ('f2030000-0000-4000-8000-0000000006b2', pg_temp.sp('b'), pg_temp.u('b2'), pg_temp.plan('b'), 'active',
        '2027-02-12 06:00+00', '2027-03-12 06:00+00', '2027-03-12 06:00+00');
select set_config('wmt.test_now', '2027-03-11 08:00+00', true);
select private.renewal_reminders();
select results_eq(
  $$ select body from public.notifications where user_id = pg_temp.u('a2') and dedupe_key like 'renewal-reminder:%' $$,
  $$ values ('Pay ₦5,000 from Membership by 11pm on Wednesday 17 March to keep ticking.') $$,
  'Lagos: the renewal reminder reads as before, in naira');
select is(
  (select dedupe_key from public.notifications where user_id = pg_temp.u('a2') and dedupe_key like 'renewal-reminder:%'),
  'renewal-reminder:f2030000-0000-4000-8000-0000000006a2:2027-03-12',
  'Lagos: the renewal reminder''s dedupe key is unchanged (12 March in Lagos)');
select results_eq(
  $$ select body from public.notifications where user_id = pg_temp.u('b2') and dedupe_key like 'renewal-reminder:%' $$,
  $$ values ('Pay $10.50 from Membership by 11pm on Tuesday 16 March to keep ticking.') $$,
  'Los Angeles: the renewal reminder names dollars and cents');
select is(
  (select dedupe_key from public.notifications where user_id = pg_temp.u('b2') and dedupe_key like 'renewal-reminder:%'),
  'renewal-reminder:f2030000-0000-4000-8000-0000000006b2:2027-03-11',
  'the renewal reminder is keyed by the member''s own date (11 March in Los Angeles), not Lagos''s');
select ok(not exists (select 1 from public.notifications where user_id in (pg_temp.u('b1'), pg_temp.u('b2')) and body like '%₦%'),
  'nothing sent to the dollar Space mentions naira');

select * from finish();
rollback;
