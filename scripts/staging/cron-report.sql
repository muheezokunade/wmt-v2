-- Read-only report on STAGING's scheduled jobs (Reviewer, #27, 14 Dec): how long each pg_cron run
-- took and whether it failed, from :'since' until now. Job names, counts, timings and error codes
-- only: no member data, addresses or keys. Changes nothing.
--
-- Usage: psql "$DB_URL" -v since='2026-12-15 08:00:00+00' -v check=0 -f scripts/staging/cron-report.sql
-- With -v check=1 it fails (psql exits 3) unless the window has runs, every run took under 2 seconds,
-- and none failed, either in pg_cron or in the job's own receipt (private.job_runs).

\set ON_ERROR_STOP on
\pset footer off
-- One read-only transaction. Never a session setting: through the transaction pooler a SET outlives
-- this connection and stays on the pooled server connection for whoever gets it next.
begin transaction read only;

\echo
\echo '== Runs per job since' :'since'
select j.jobname as job, count(*) as runs,
       count(*) filter (where d.status <> 'succeeded') as failed,
       round(avg(extract(epoch from d.end_time - d.start_time))::numeric, 2) as avg_s,
       round(max(extract(epoch from d.end_time - d.start_time))::numeric, 2) as max_s
  from cron.job_run_details d join cron.job j on j.jobid = d.jobid
 where d.start_time >= :'since'::timestamptz
 group by j.jobname order by j.jobname;

\echo '== Runs of 2 s or more, or not succeeded'
select j.jobname as job, to_char(d.start_time at time zone 'UTC', 'DD HH24:MI:SS') as started_utc,
       round(extract(epoch from d.end_time - d.start_time)::numeric, 2) as seconds, d.status,
       left(regexp_replace(coalesce(d.return_message, ''), '\s+', ' ', 'g'), 100) as message
  from cron.job_run_details d join cron.job j on j.jobid = d.jobid
 where d.start_time >= :'since'::timestamptz
   and (d.status <> 'succeeded' or d.end_time - d.start_time >= interval '2 seconds' or d.end_time is null)
 order by d.start_time;

\echo '== Job receipts that failed (private.job_runs), since' :'since'
select job, error_code, count(*) as runs,
       to_char(max(finished_at) at time zone 'UTC', 'DD HH24:MI') as last_utc
  from private.job_runs
 where started_at >= :'since'::timestamptz and not ok
 group by job, error_code order by job;

\echo '== Schedules'
select jobname as job, schedule, active,
       command like 'select case when exists%' as skips_when_idle
  from cron.job order by jobname;

\echo '== Size of the per-member loops'
select (select count(*) from public.memberships m join public.spaces s on s.id = m.space_id and s.status = 'active'
         where m.status = 'active') as active_memberships,
       (select count(*) from auth.users) as accounts;

\echo '== Database sessions by state'
select coalesce(usename, '(system)') as login, coalesce(state, '-') as state, count(*) as sessions
  from pg_stat_activity group by 1, 2 order by 1, 2;

rollback;

select (:check)::int = 1 as checking \gset
\if :checking
  select
    (select count(*) from cron.job_run_details where start_time >= :'since'::timestamptz) as runs,
    (select count(*) from cron.job_run_details where start_time >= :'since'::timestamptz
      and (status <> 'succeeded' or end_time is null or end_time - start_time >= interval '2 seconds')) as bad_runs,
    (select count(*) from private.job_runs where started_at >= :'since'::timestamptz and not ok) as bad_receipts
  \gset
  \echo
  \echo 'Check: runs' :runs ', slow or failed runs' :bad_runs ', failed receipts' :bad_receipts
  select :runs >= 5 and :bad_runs = 0 and :bad_receipts = 0 as passed \gset
  \if :passed
    \echo 'PASS: every run under 2 s and none failed.'
  \else
    \echo 'FAIL: see the tables above.'
    select 1/0 as check_failed;
  \endif
\endif
