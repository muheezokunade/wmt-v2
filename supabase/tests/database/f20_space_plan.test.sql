-- F-20 / F-12 (#273, #265): a Space added after launch can sell memberships. On main:
--   - a Space created with a fee gets no membership plan (the plan trigger only fires on update), so
--     its checkout raises no_plan;
--   - a new plan from a fee or trial change goes back to NGN, whatever the Space sold in.
--
--   Space B  Los Angeles   created with a $10.50 fee and a 7-day trial
--   Space C  Lagos         created free, sets a fee later
-- Synthetic rows only, rolled back at the end. No Paystack call is made.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(5);

insert into public.spaces (id, slug, name) values
  ('f2020000-0000-4000-8000-00000000000b', 'f20s-pacific', 'F20S Pacific'),
  ('f2020000-0000-4000-8000-00000000000c', 'f20s-free', 'F20S Free');
insert into public.space_settings (space_id, default_time_zone, membership_fee_kobo, trial_days) values
  ('f2020000-0000-4000-8000-00000000000b', 'America/Los_Angeles', 1050, 7),
  ('f2020000-0000-4000-8000-00000000000c', 'Africa/Lagos', 0, 0);

create function pg_temp.sp(p text) returns uuid language sql as $$ select ('f2020000-0000-4000-8000-00000000000' || p)::uuid $$;

-- 1. A Space created with a fee has a plan at once -------------------------------------------------
select results_eq($$ select amount_kobo, trial_days, currency from public.member_plans where space_id = pg_temp.sp('b') and active $$,
  $$ values (1050::bigint, 7::smallint, 'NGN'::text) $$,
  'a Space created with a fee gets one active plan from its settings, so checkout has a plan');

-- 2. A free Space sells nothing until it sets a fee ------------------------------------------------
select is((select count(*)::int from public.member_plans where space_id = pg_temp.sp('c')), 0,
  'a Space created free has no plan');
update public.space_settings set membership_fee_kobo = 300000 where space_id = pg_temp.sp('c');
select results_eq($$ select amount_kobo, currency from public.member_plans where space_id = pg_temp.sp('c') and active $$,
  $$ values (300000::bigint, 'NGN'::text) $$,
  'setting a fee later makes its plan, in naira when the Space has never sold in anything else');

-- 3. A fee change keeps the Space's currency -------------------------------------------------------
-- (On main Space B has no plan yet; give it one in dollars either way, so this check shows its own result.)
insert into public.member_plans (space_id, name, amount_kobo, currency, trial_days)
select pg_temp.sp('b'), 'Membership', 1050, 'USD', 7
 where not exists (select 1 from public.member_plans where space_id = pg_temp.sp('b'));
update public.member_plans set currency = 'USD' where space_id = pg_temp.sp('b');
update public.space_settings set membership_fee_kobo = 1050, trial_days = 7 where space_id = pg_temp.sp('b');  -- no change
select is((select count(*)::int from public.member_plans where space_id = pg_temp.sp('b')), 1,
  'an update that changes nothing makes no new plan');
update public.space_settings set trial_days = 5 where space_id = pg_temp.sp('b');
select results_eq($$ select amount_kobo, trial_days, currency from public.member_plans where space_id = pg_temp.sp('b') and active $$,
  $$ values (1050::bigint, 5::smallint, 'USD'::text) $$,
  'a new plan from a settings change keeps the currency the Space sells in');

select * from finish();
rollback;
