-- PAY-07. Done when: a new member is asked to pay on day 8 and is charged when they pay; the next
-- charge is a month after the free days end.
-- u1 ticks first on 2 Mar: the trial runs to the lock of 11 Mar; asked on day 8 (9 Mar); pays on
-- 9 Mar; FREE-DAYS: the month starts when the trial ends, so it renews 11 Apr. u2 never pays: 5 days' grace from the trial's end. The owner and a member
-- moved from the old app never start a trial.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(15);

select set_config('wmt.test_now', '2027-03-01 08:00+00', true);
insert into auth.users (id, email) values
  ('f7000000-0000-4000-8000-0000000000e0', 'p7-owner@example.test'),
  ('f7000000-0000-4000-8000-0000000000e1', 'p7-u1@example.test'),
  ('f7000000-0000-4000-8000-0000000000e2', 'p7-u2@example.test'),
  ('f7000000-0000-4000-8000-0000000000e3', 'p7-u3@example.test');
insert into public.spaces (id, slug, name) values ('f7000000-0000-4000-8000-0000000000a1', 'p7-trial', 'Trial');
-- The plan first: since F-20 (#273) settings with a fee make a plan for a Space that has none.
insert into public.member_plans (id, space_id, name, amount_kobo, trial_days) values
  ('f7000000-0000-4000-8000-0000000000b1', 'f7000000-0000-4000-8000-0000000000a1', 'Monthly', 500000, 10);
insert into public.space_settings (space_id, salah_built_in, membership_fee_kobo, trial_days)
values ('f7000000-0000-4000-8000-0000000000a1', true, 500000, 10);
insert into public.memberships (space_id, user_id, role) values
  ('f7000000-0000-4000-8000-0000000000a1', 'f7000000-0000-4000-8000-0000000000e0', 'owner'),
  ('f7000000-0000-4000-8000-0000000000a1', 'f7000000-0000-4000-8000-0000000000e1', 'member'),
  ('f7000000-0000-4000-8000-0000000000a1', 'f7000000-0000-4000-8000-0000000000e2', 'member'),
  ('f7000000-0000-4000-8000-0000000000a1', 'f7000000-0000-4000-8000-0000000000e3', 'member');
-- u3 came from the old app.
insert into migration.id_map (old_table, old_id, new_id) values ('users', 'f7000000-0000-4000-8000-0000000000ee', 'f7000000-0000-4000-8000-0000000000e3');

create function pg_temp.tick(p_user text, p_day date) returns void language sql as $$
  insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select t.space_id, t.id, t.owner_id, p_day, true, private.rules_now(), gen_random_uuid()
    from public.tasks t where t.owner_id = p_user::uuid and t.builtin = 'fajr' and t.effective_to is null
  on conflict (task_id, day) do update set done = true
$$;
create function pg_temp.sub(p_user text) returns public.subscriptions language sql as $$
  select * from public.subscriptions where user_id = p_user::uuid order by created_at desc limit 1
$$;

select is((select count(*)::int from public.subscriptions where space_id = 'f7000000-0000-4000-8000-0000000000a1'), 0,
  'no card, nothing to start: no membership until the first check-in');

-- The first check-in starts the trial ---------------------------------------------------------------------
select set_config('wmt.test_now', '2027-03-02 08:00+00', true);
select pg_temp.tick('f7000000-0000-4000-8000-0000000000e1', '2027-03-02');
select pg_temp.tick('f7000000-0000-4000-8000-0000000000e2', '2027-03-02');
select results_eq(
  $$ select status::text, trial_ends_at, plan_id from pg_temp.sub('f7000000-0000-4000-8000-0000000000e1') $$,
  $$ values ('trialing', private.lock_at('f7000000-0000-4000-8000-0000000000a1', 'f7000000-0000-4000-8000-0000000000e1', '2027-03-11'),
             'f7000000-0000-4000-8000-0000000000b1'::uuid) $$,
  'the first check-in starts a 10-day trial (2 to 11 Mar, to the lock)');
select pg_temp.tick('f7000000-0000-4000-8000-0000000000e1', '2027-03-02');
select is((select count(*)::int from public.subscriptions where user_id = 'f7000000-0000-4000-8000-0000000000e1'), 1, 'once');
select pg_temp.tick('f7000000-0000-4000-8000-0000000000e0', '2027-03-02');
select is((select count(*)::int from public.subscriptions where user_id = 'f7000000-0000-4000-8000-0000000000e0'), 0, 'the owner has no trial');
select pg_temp.tick('f7000000-0000-4000-8000-0000000000e3', '2027-03-02');
select is((select count(*)::int from public.subscriptions where user_id = 'f7000000-0000-4000-8000-0000000000e3'), 0,
  'nor a member moved from the old app (their membership comes with them)');

-- Asked to pay from day 8 ------------------------------------------------------------------------------
select set_config('wmt.test_now', '2027-03-08 08:00+00', true);   -- day 7
select private.trial_payments();
select is((select count(*)::int from public.notifications where user_id = 'f7000000-0000-4000-8000-0000000000e1' and dedupe_key like 'trial-pay:%'), 0,
  'not asked on day 7');
select set_config('wmt.test_now', '2027-03-09 08:00+00', true);   -- day 8
select private.trial_payments();
select private.trial_payments();
select results_eq(
  $$ select title, url from public.notifications where user_id = 'f7000000-0000-4000-8000-0000000000e1' and dedupe_key like 'trial-pay:%' $$,
  $$ values ('Your free trial ends Thursday 11 March', '/you/membership') $$, 'asked to pay on day 8, once');
select is((pg_temp.sub('f7000000-0000-4000-8000-0000000000e1')).status::text, 'trialing', 'still in the trial');

-- u1 pays on day 8: charged now, and keeps the free days left (FREE-DAYS) ------------------------------------------------------
create temp table started as
select public.begin_membership_payment('f7000000-0000-4000-8000-0000000000a1', 'f7000000-0000-4000-8000-0000000000e1', 'p7-u1@example.test') j;
select is(public.apply_payment_success((select j ->> 'reference' from started),
  jsonb_build_object('status', 'success', 'amount', 500000, 'currency', 'NGN', 'channel', 'card', 'paid_at', '2027-03-09T09:00:00Z',
                     'id', 4700000001, 'customer', jsonb_build_object('customer_code', 'CUS_p7test', 'email', 'p7-u1@example.test'))),
  'applied', 'paying in the trial is charged when they pay');
select results_eq(
  $$ select status::text, current_period_start, next_charge_at, trial_ends_at from pg_temp.sub('f7000000-0000-4000-8000-0000000000e1') $$,
  $$ select 'active', x, x + interval '1 month', null::timestamptz
       from private.lock_at('f7000000-0000-4000-8000-0000000000a1', 'f7000000-0000-4000-8000-0000000000e1', '2027-03-11') x $$,
  'the first month starts when the trial ends, and the next charge is a month later');

-- u2 never pays: 5 days' grace from the trial's end, then blocked as for any unpaid fee ----------------------
select set_config('wmt.test_now', '2027-03-11 23:00+00', true);   -- just past the trial's last lock
select is(private.trial_payments(), 1, 'the unpaid trial ends');
select results_eq(
  $$ select status::text, grace_ends_at from pg_temp.sub('f7000000-0000-4000-8000-0000000000e2') $$,
  $$ values ('past_due', private.lock_at('f7000000-0000-4000-8000-0000000000a1', 'f7000000-0000-4000-8000-0000000000e2', '2027-03-11') + interval '5 days') $$,
  'with 5 days'' grace to pay');
select is((select count(*)::int from public.notifications where user_id = 'f7000000-0000-4000-8000-0000000000e2' and dedupe_key like 'trial-ended:%'), 1,
  'and told so');
select is(private.trial_payments(), 0, 'safe to run twice');

-- The price comes from Space settings --------------------------------------------------------------------
update public.space_settings set membership_fee_kobo = 600000 where space_id = 'f7000000-0000-4000-8000-0000000000a1';
select results_eq(
  $$ select (select amount_kobo from public.member_plans where space_id = 'f7000000-0000-4000-8000-0000000000a1' and active),
            (select p.amount_kobo from public.member_plans p where p.id = (pg_temp.sub('f7000000-0000-4000-8000-0000000000e1')).plan_id) $$,
  $$ values (600000::bigint, 500000::bigint) $$, 'a new fee in Space settings is the plan for new members; a paying member keeps theirs');

select * from finish();
rollback;
