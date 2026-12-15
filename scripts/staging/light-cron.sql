-- Staging background jobs (Reviewer, #27, 14 Dec 06:35 Lagos): make STAGING's scheduled work fit
-- the Free Nano instance. Production's schedules are the ones in supabase/migrations and are never
-- changed here. Applied by .github/workflows/staging-cron.yml and after every staging migration run
-- (.github/workflows/migrations.yml), because a migration that calls cron.schedule puts a job back
-- to its production schedule. Undo: scripts/staging/light-cron-undo.sql.
--
-- 1. Less often, on staging only:
--      wmt-close-due-days             every minute (F-03) -> hourly at :02 (2 minutes after the 23:00 lock)
--      wmt-expire-extension-requests  every 10 min      -> hourly at :27
--      wmt-queue-notifications        :05 :20 :35 :50   -> :05 and :35
-- 2. Skip fast when there is nothing to do: the jobs whose work is one simple query first ask
--    `exists` with that query's own condition, and only then call private.run_job. A skipped run
--    still records a successful receipt (private.job_runs), so Job health doesn't call it late.
--    The two per-member loops (day closer, notification queue) have no cheap exact test; for them
--    the fix is running less often.
-- 3. Job health on staging allows for the slower schedules (private.job_expectations.max_age).
--
-- Tests never wait for cron: a test that needs a job calls its function directly.
--
-- Usage: psql "$DB_URL" -v target=staging -f scripts/staging/light-cron.sql

\set ON_ERROR_STOP on
select :'target' = 'staging' as is_staging \gset
\if :is_staging
\else
  \echo 'Refusing: pass -v target=staging. This script is for staging only.'
  select 1/0;
\endif

begin;

create temporary table light_cron (jobname text primary key, schedule text, command text) on commit drop;

insert into light_cron values
  ('wmt-close-due-days', '2 * * * *',
   $c$select private.run_job('wmt-close-due-days');$c$),
  ('wmt-queue-notifications', '5,35 * * * *',
   $c$select private.run_job('wmt-queue-notifications');$c$),
  ('wmt-expire-extension-requests', '27 * * * *',
   $c$select case when exists (select 1 from public.extension_requests where status = 'pending' and deadline <= private.rules_now()) then private.run_job('wmt-expire-extension-requests') else public.record_job_run('wmt-expire-extension-requests', clock_timestamp(), true, null, 0) end;$c$),
  ('wmt-expire-pardons', '20 * * * *',
   $c$select case when exists (select 1 from public.pardon_requests where status = 'open' and created_at <= now() - interval '7 days') then private.run_job('wmt-expire-pardons') else public.record_job_run('wmt-expire-pardons', clock_timestamp(), true, null, 0) end;$c$),
  ('wmt-block-lapsed-memberships', '10 * * * *',
   $c$select case when exists (select 1 from public.subscriptions where status = 'past_due' and grace_ends_at is not null and grace_ends_at <= private.rules_now()) then private.run_job('wmt-block-lapsed-memberships') else public.record_job_run('wmt-block-lapsed-memberships', clock_timestamp(), true, null, 0) end;$c$),
  ('wmt-trial-payments', '10 * * * *',
   $c$select case when exists (select 1 from public.subscriptions where status = 'trialing' and trial_ends_at is not null and trial_ends_at - interval '3 days' <= private.rules_now()) then private.run_job('wmt-trial-payments') else public.record_job_run('wmt-trial-payments', clock_timestamp(), true, null, 0) end;$c$),
  ('wmt-end-cancelled-memberships', '20 0 * * *',
   $c$select case when exists (select 1 from public.membership_exits x join public.subscriptions s on s.id = x.subscription_id and s.status = 'cancelled' where x.ended_at is null and x.access_until <= private.rules_now()) then private.run_job('wmt-end-cancelled-memberships') else public.record_job_run('wmt-end-cancelled-memberships', clock_timestamp(), true, null, 0) end;$c$);

-- Every job named here must exist: a renamed job fails the run instead of being skipped quietly.
do $$
declare v_missing text;
begin
  select string_agg(l.jobname, ', ') into v_missing
    from pg_temp.light_cron l left join cron.job j on j.jobname = l.jobname
   where j.jobid is null;
  if v_missing is not null then
    raise exception 'Not scheduled on this database: %', v_missing;
  end if;
end;
$$;

select cron.alter_job(j.jobid, schedule => l.schedule, command => l.command)
  from pg_temp.light_cron l join cron.job j on j.jobname = l.jobname;

update private.job_expectations set max_age = interval '65 minutes'
 where job in ('wmt-close-due-days', 'wmt-expire-extension-requests');
update private.job_expectations set max_age = interval '35 minutes'
 where job = 'wmt-queue-notifications';

commit;

\echo 'Staging schedules now:'
select jobname, schedule, active, command like 'select case when exists%' as skips_when_idle
  from cron.job order by jobname;
