-- F-20 / F-12 (#273, #265): the payments jobs work for a Space that isn't WMT. On main:
--   - a Space created with a fee gets no membership plan (the plan trigger only fires on update), so
--     its checkout would raise no_plan;
--   - a new plan from a fee change goes back to NGN, whatever the Space sold in;
--   - trial and renewal reminders always say "₦", and the renewal reminder's dedupe key uses a Lagos
--     date for every Space.
--
--   Space A  Lagos (UTC+1)         NGN 5,000, 10-day trial
--   Space B  Los Angeles (UTC-8)   USD 10.50, 7-day trial
-- Synthetic rows only, rolled back at the end. Test keys: no Paystack call is made.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(9);

insert into auth.users (id, email)
select ('f2010000-0000-4000-8000-0000000000' || x)::uuid, 'f20-pay-' || x || '@example.test'
  from unnest(array['a1', 'a2', 'b1', 'b2']) x;
insert into public.spaces (id, slug, name) values
  ('f2010000-0000-4000-8000-00000000000a', 'f20p-lagos', 'F20P Lagos'),
  ('f2010000-0000-4000-8000-00000000000b', 'f20p-pacific', 'F20P Pacific');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone, membership_fee_kobo, trial_days) values
  ('f2010000-0000-4000-8000-00000000000a', 'Africa/Lagos', false, 500000, 10),
  ('f2010000-0000-4000-8000-00000000000b', 'America/Los_Angeles', false, 1050, 7);
insert into public.memberships (space_id, user_id, role)
select ('f2010000-0000-4000-8000-00000000000' || left(x, 1))::uuid, ('f2010000-0000-4000-8000-0000000000' || x)::uuid, 'member'
  from unnest(array['a1', 'a2', 'b1', 'b2']) x;

create function pg_temp.sp(p text) returns uuid language sql as $$ select ('f2010000-0000-4000-8000-00000000000' || p)::uuid $$;
create function pg_temp.u(p text) returns uuid language sql as $$ select ('f2010000-0000-4000-8000-0000000000' || p)::uuid $$;
create function pg_temp.plan(p text) returns public.member_plans language sql as $$
  select * from public.member_plans where space_id = pg_temp.sp(p) and active order by created_at desc limit 1
$$;

-- 1. A Space created with a fee has a plan at once -------------------------------------------------
select results_eq($$ select amount_kobo, trial_days, currency from public.member_plans where space_id = pg_temp.sp('b') and active $$,
  $$ values (1050::bigint, 7::smallint, 'NGN'::text) $$,
  'a Space created with a fee gets one active plan from its settings, so checkout has a plan');

-- 2. A fee change keeps the Space's currency -------------------------------------------------------
update public.member_plans set currency = 'USD' where space_id = pg_temp.sp('b');
update public.space_settings set membership_fee_kobo = 1050, trial_days = 7 where space_id = pg_temp.sp('b');  -- no change
update public.space_settings set membership_fee_kobo = 1050, trial_days = 5 where space_id = pg_temp.sp('b');
select results_eq($$ select amount_kobo, trial_days, currency from public.member_plans where space_id = pg_temp.sp('b') and active $$,
  $$ values (1050::bigint, 5::smallint, 'USD'::text) $$,
  'a new plan from a settings change keeps the currency the Space sells in');
select is((select count(*)::int from public.member_plans where space_id = pg_temp.sp('b')), 2,
  'an update that changes nothing makes no new plan');

-- (On main Space A has no plan; make one so the reminder checks below still run and show their own result.)
insert into public.member_plans (space_id, name, amount_kobo, trial_days)
select pg_temp.sp('a'), 'Membership', 500000, 10
 where not exists (select 1 from public.member_plans where space_id = pg_temp.sp('a') and active);

-- 3. Trial reminders: the plan's currency, the Space's date --------------------------------------
insert into public.subscriptions (id, space_id, user_id, plan_id, status, trial_ends_at)
values ('f2010000-0000-4000-8000-0000000005a1', pg_temp.sp('a'), pg_temp.u('a1'), (pg_temp.plan('a')).id, 'trialing', '2027-03-12 22:00+00'),
       ('f2010000-0000-4000-8000-0000000005b1', pg_temp.sp('b'), pg_temp.u('b1'), (pg_temp.plan('b')).id, 'trialing', '2027-03-12 06:00+00');
select set_config('wmt.test_now', '2027-03-10 12:00+00', true);
select private.trial_payments();
select results_eq(
  $$ select title, body from public.notifications where user_id = pg_temp.u('a1') and dedupe_key like 'trial-pay:%' $$,
  $$ values ('Your free trial ends Friday 12 March',
             'Pay ₦5,000 from Membership to keep going. Your membership then renews on the day you pay.') $$,
  'Lagos: the trial reminder reads as before, in naira');
select results_eq(
  $$ select title, body from public.notifications where user_id = pg_temp.u('b1') and dedupe_key like 'trial-pay:%' $$,
  $$ values ('Your free trial ends Thursday 11 March',
             'Pay $10.50 from Membership to keep going. Your membership then renews on the day you pay.') $$,
  'Los Angeles: the trial reminder names dollars and cents, and the local end date');

-- 4. Renewal reminders: the plan's currency, the member's local date in the dedupe key ------------
insert into public.subscriptions (id, space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
values ('f2010000-0000-4000-8000-0000000006a2', pg_temp.sp('a'), pg_temp.u('a2'), (pg_temp.plan('a')).id, 'active',
        '2027-02-12 06:00+00', '2027-03-12 06:00+00', '2027-03-12 06:00+00'),
       ('f2010000-0000-4000-8000-0000000006b2', pg_temp.sp('b'), pg_temp.u('b2'), (pg_temp.plan('b')).id, 'active',
        '2027-02-12 06:00+00', '2027-03-12 06:00+00', '2027-03-12 06:00+00');
select set_config('wmt.test_now', '2027-03-11 08:00+00', true);
select private.renewal_reminders();
select results_eq(
  $$ select body from public.notifications where user_id = pg_temp.u('a2') and dedupe_key like 'renewal-reminder:%' $$,
  $$ values ('Pay ₦5,000 from Membership to keep ticking.') $$,
  'Lagos: the renewal reminder reads as before, in naira');
select results_eq(
  $$ select body from public.notifications where user_id = pg_temp.u('b2') and dedupe_key like 'renewal-reminder:%' $$,
  $$ values ('Pay $10.50 from Membership to keep ticking.') $$,
  'Los Angeles: the renewal reminder names dollars and cents');
select is(
  (select dedupe_key from public.notifications where user_id = pg_temp.u('b2') and dedupe_key like 'renewal-reminder:%'),
  'renewal-reminder:f2010000-0000-4000-8000-0000000006b2:2027-03-11',
  'the renewal reminder is keyed by the member''s own date (11 March in Los Angeles), not Lagos''s');
select ok(not exists (select 1 from public.notifications where user_id in (pg_temp.u('b1'), pg_temp.u('b2')) and body like '%₦%'),
  'nothing sent to the dollar Space mentions naira');

select * from finish();
rollback;
