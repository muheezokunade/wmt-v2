-- F-07 (#27, 15 Dec): a scheduled job must not fail because one subscription has no member.
-- Since DEC-32 a payment record outlives its account (user_id set null). On staging, one trialing
-- subscription whose account was removed made wmt-trial-payments fail every hour with 23502
-- (null user_id in notifications), so no other member got a trial reminder or a trial end.
--   Space  Lagos, NGN 5,000 plan
--   e1     a member on trial, ending within 3 days: gets the reminder
--   (none) a trial that ended, account removed: ends like any other trial, with no notification
--   (none) an active subscription renewing tomorrow, account removed: no reminder, no failure
-- Synthetic rows only, rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(6);

select set_config('wmt.test_now', '2027-03-01 08:00+00', true);
insert into auth.users (id, email) values ('f0700000-0000-4000-8000-0000000000e1', 'f07-nomember@example.test');
insert into public.spaces (id, slug, name) values ('f0700000-0000-4000-8000-0000000000a1', 'f07-nomember', 'F07 no member');
insert into public.space_settings (space_id, default_time_zone) values ('f0700000-0000-4000-8000-0000000000a1', 'Africa/Lagos')
  on conflict (space_id) do update set default_time_zone = excluded.default_time_zone;
insert into public.member_plans (id, space_id, name, amount_kobo, trial_days) values
  ('f0700000-0000-4000-8000-0000000000b1', 'f0700000-0000-4000-8000-0000000000a1', 'Monthly', 500000, 10);
insert into public.memberships (space_id, user_id, role) values
  ('f0700000-0000-4000-8000-0000000000a1', 'f0700000-0000-4000-8000-0000000000e1', 'member');
insert into public.subscriptions (id, space_id, user_id, plan_id, status, trial_ends_at, next_charge_at) values
  ('f0700000-0000-4000-8000-0000000000c1', 'f0700000-0000-4000-8000-0000000000a1', 'f0700000-0000-4000-8000-0000000000e1',
   'f0700000-0000-4000-8000-0000000000b1', 'trialing', '2027-03-03 22:00+00', null),
  ('f0700000-0000-4000-8000-0000000000c2', 'f0700000-0000-4000-8000-0000000000a1', null,
   'f0700000-0000-4000-8000-0000000000b1', 'trialing', '2027-02-28 22:00+00', null),
  ('f0700000-0000-4000-8000-0000000000c3', 'f0700000-0000-4000-8000-0000000000a1', null,
   'f0700000-0000-4000-8000-0000000000b1', 'active', null, '2027-03-02 08:00+00');

select private.run_job('wmt-trial-payments');
select is((select ok from private.job_runs where job = 'wmt-trial-payments' order by id desc limit 1), true,
  'F-07 trial payments: a trial whose account was removed doesn''t make the job fail');
select is((select count(*)::int from public.notifications
            where user_id = 'f0700000-0000-4000-8000-0000000000e1' and title like 'Your free trial ends%'), 1,
  'F-07 trial payments: the member on trial still gets the reminder');
select is((select status::text from public.subscriptions where id = 'f0700000-0000-4000-8000-0000000000c2'), 'past_due',
  'F-07 trial payments: the trial with no account still ends, like any other trial');

select private.run_job('wmt-renewal-reminders');
select is((select ok from private.job_runs where job = 'wmt-renewal-reminders' order by id desc limit 1), true,
  'F-07 renewal reminders: a renewal whose account was removed doesn''t make the job fail');

select lives_ok($$ select private.queue_notification('f0700000-0000-4000-8000-0000000000a1', null, 'system', 'T', 'B',
                                                     '/today', 'f07-no-member') $$,
  'F-07 notifications: a notification for no member is skipped, not an error');
select is((select count(*)::int from public.notifications where dedupe_key = 'f07-no-member'), 0,
  'F-07 notifications: and nothing is queued');

select * from finish();
rollback;
