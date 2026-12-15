-- Staging background jobs: checks for scripts/staging/light-cron.sql on a fresh local database
-- (.github/workflows/staging-cron.yml, job "local"). Run after light-cron.sql. Rolls back.
-- A job with nothing to do records a skip receipt (processed_rows 0) without calling its function;
-- a job with work calls private.run_job, whose receipt has no row count, and the work is done.
\set ON_ERROR_STOP on
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(9);

create function pg_temp.run(p_job text) returns void language plpgsql as $$
declare v_command text;
begin
  select command into strict v_command from cron.job where jobname = p_job;
  execute v_command;
end $$;
create function pg_temp.last_rows(p_job text) returns bigint language sql as $$
  select processed_rows from private.job_runs where job = p_job order by id desc limit 1
$$;

select results_eq(
  $$ select jobname::text, schedule::text from cron.job
      where jobname in ('wmt-close-due-days', 'wmt-expire-extension-requests', 'wmt-queue-notifications')
      order by jobname $$,
  $$ values ('wmt-close-due-days', '2 * * * *'), ('wmt-expire-extension-requests', '27 * * * *'),
            ('wmt-queue-notifications', '5,35 * * * *') $$,
  'Staging jobs: the day closer and extension expiry run hourly, the notification queue twice an hour');

select is((select count(*)::int from cron.job where command like 'select case when exists%'), 5,
  'Staging jobs: five jobs ask whether there is work before running');

select is((select max_age from private.job_expectations where job = 'wmt-close-due-days'), interval '65 minutes',
  'Staging jobs: Job health allows for the hourly day closer');

-- Nothing to do: every skipping job records a successful receipt without running.
select pg_temp.run(j) from unnest(array['wmt-expire-extension-requests', 'wmt-expire-pardons',
  'wmt-block-lapsed-memberships', 'wmt-trial-payments', 'wmt-end-cancelled-memberships']) j;
select is((select count(*)::int from private.job_runs
            where ok and processed_rows = 0 and job in ('wmt-expire-extension-requests', 'wmt-expire-pardons',
              'wmt-block-lapsed-memberships', 'wmt-trial-payments', 'wmt-end-cancelled-memberships')), 5,
  'Staging jobs: with nothing to do, each of the five skips and records a successful receipt');

-- Work to do: a trial three days from its end, and a lapsed grace period.
select set_config('wmt.test_now', '2027-03-01 08:00+00', true);
insert into auth.users (id, email) values ('5c000000-0000-4000-8000-0000000000e1', 'stg-cron@example.test');
insert into public.spaces (id, slug, name) values ('5c000000-0000-4000-8000-0000000000a1', 'stg-cron', 'Staging cron');
insert into public.member_plans (id, space_id, name, amount_kobo, trial_days) values
  ('5c000000-0000-4000-8000-0000000000b1', '5c000000-0000-4000-8000-0000000000a1', 'Monthly', 500000, 10);
insert into public.memberships (space_id, user_id, role) values
  ('5c000000-0000-4000-8000-0000000000a1', '5c000000-0000-4000-8000-0000000000e1', 'member');
insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at)
values ('5c000000-0000-4000-8000-0000000000a1', '5c000000-0000-4000-8000-0000000000e1',
        '5c000000-0000-4000-8000-0000000000b1', 'trialing', '2027-03-03 22:00+00');

select pg_temp.run('wmt-trial-payments');
select is(pg_temp.last_rows('wmt-trial-payments'), null::bigint,
  'Staging jobs: a trial ending within 3 days runs the trial job');
select is((select count(*)::int from public.notifications
            where user_id = '5c000000-0000-4000-8000-0000000000e1' and title like 'Your free trial ends%'), 1,
  'Staging jobs: and the member is asked to pay');

select pg_temp.run('wmt-block-lapsed-memberships');
select is(pg_temp.last_rows('wmt-block-lapsed-memberships'), 0::bigint,
  'Staging jobs: no grace period has ended, so blocking skips');

update public.subscriptions set status = 'past_due', grace_ends_at = '2027-02-28 00:00+00'
 where user_id = '5c000000-0000-4000-8000-0000000000e1';
select pg_temp.run('wmt-block-lapsed-memberships');
select is(pg_temp.last_rows('wmt-block-lapsed-memberships'), null::bigint,
  'Staging jobs: a grace period that has ended runs the blocking job');
select is((select status::text from public.subscriptions where user_id = '5c000000-0000-4000-8000-0000000000e1'),
  'blocked', 'Staging jobs: and the membership is blocked');

select * from finish();
rollback;
