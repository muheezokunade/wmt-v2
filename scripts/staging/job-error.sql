-- Why does a scheduled job fail on STAGING? private.run_job keeps only the error code, so this runs
-- the job's function once inside a transaction that is always rolled back, and prints the error
-- message only (terse: no DETAIL, so no row contents). Changes nothing.
-- Usage: psql "$DB_URL" -v target=staging -v job=wmt-trial-payments -f scripts/staging/job-error.sql

\set ON_ERROR_STOP on
select :'target' = 'staging' as is_staging \gset
\if :is_staging
\else
  \echo 'Refusing: pass -v target=staging. This script is for staging only.'
  select 1/0;
\endif

select case :'job'
  when 'wmt-close-due-days' then 'close_due_days'
  when 'wmt-queue-notifications' then 'queue_due_notifications'
  when 'wmt-expire-extension-requests' then 'expire_extension_requests'
  when 'wmt-trial-payments' then 'trial_payments'
  when 'wmt-block-lapsed-memberships' then 'block_lapsed_memberships'
  when 'wmt-renewal-reminders' then 'renewal_reminders'
  when 'wmt-expire-pardons' then 'expire_pardons'
  when 'queue-learn-milestones' then 'queue_learn_milestones'
  when 'wmt-end-cancelled-memberships' then 'end_cancelled_memberships'
  when 'wmt-family-prompts' then 'post_family_prompts'
end as fn \gset

\set VERBOSITY terse
\set ON_ERROR_STOP off
begin;
set local statement_timeout = '60s';
\echo 'Running' :'job' '(private.':fn'()) once, rolled back:'
select private.:"fn"() as result;
rollback;
