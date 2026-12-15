-- Undo scripts/staging/light-cron.sql on STAGING: puts the seven jobs back to the schedules and
-- commands in supabase/migrations (F-07 20270221101000; the day closer every minute since F-03
-- 20270221250000), and Job health back to their max ages.
-- Usage: psql "$DB_URL" -v target=staging -f scripts/staging/light-cron-undo.sql

\set ON_ERROR_STOP on
select :'target' = 'staging' as is_staging \gset
\if :is_staging
\else
  \echo 'Refusing: pass -v target=staging. This script is for staging only.'
  select 1/0;
\endif

begin;

select cron.alter_job(j.jobid, schedule => v.schedule, command => format('select private.run_job(%L);', v.jobname))
  from (values
    ('wmt-close-due-days', '* * * * *'),
    ('wmt-queue-notifications', '5,20,35,50 * * * *'),
    ('wmt-expire-extension-requests', '*/10 * * * *'),
    ('wmt-expire-pardons', '20 * * * *'),
    ('wmt-block-lapsed-memberships', '10 * * * *'),
    ('wmt-trial-payments', '10 * * * *'),
    ('wmt-end-cancelled-memberships', '20 0 * * *')
  ) v(jobname, schedule)
  join cron.job j on j.jobname = v.jobname;

update private.job_expectations set max_age = interval '2 minutes'
 where job = 'wmt-close-due-days';
update private.job_expectations set max_age = interval '20 minutes'
 where job = 'wmt-queue-notifications';
update private.job_expectations set max_age = interval '15 minutes'
 where job = 'wmt-expire-extension-requests';

commit;

select jobname, schedule, command from cron.job order by jobname;
