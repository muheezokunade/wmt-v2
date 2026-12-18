-- AUD-08 (re-audit, #27, 17 Dec): pg_cron keeps a row in cron.job_run_details for every run of every
-- job, and nothing removed them. A nightly job now trims runs that ended more than 7 days ago.
-- Like A-06 it starts in count-only mode; deleting needs Muheez's yes per environment (runbook).
-- AUD2-07b (18 Dec): Muheez approved deleting; the window is now 30 days. All fixtures roll back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(9);

select is((select count(*) from cron.job where jobname = 'wmt-aud08-cron-history' and schedule = '35 4 * * *'), 1::bigint,
  'AUD-08: one nightly schedule');
select is((select command from cron.job where jobname = 'wmt-aud08-cron-history'), 'select private.aud08_nightly(true);',
  'AUD-08: it deletes, since AUD2-07b');
select ok(not has_function_privilege('authenticated', 'private.aud08_purge_cron_history(boolean)', 'execute')
      and not has_function_privilege('anon', 'private.aud08_nightly(boolean)', 'execute')
      and not has_function_privilege('service_role', 'private.aud08_purge_cron_history(boolean)', 'execute'),
  'AUD-08: members, anon and the service key can''t call it');

-- Fixture runs: 31 days old, exactly 30 days, 1 day, and one still running that started 40 days ago.
-- (runid is given, because the postgres role can't use pg_cron's own sequence.)
insert into cron.job_run_details (jobid, runid, job_pid, database, username, command, status, return_message, start_time, end_time)
select 0, 900000000 + n, 0, 'postgres', 'postgres', 'aud08 ' || k, s, null, now() - st, now() - en
  from (values (1, 'old', 'succeeded', interval '31 days', interval '31 days'),
               (2, 'edge', 'succeeded', interval '30 days', interval '30 days'),
               (3, 'new', 'failed', interval '1 day', interval '1 day'),
               (4, 'running', 'running', interval '40 days', null)) v (n, k, s, st, en);

select ok(private.aud08_purge_cron_history() >= 1, 'AUD-08: count-only mode counts the old run');
select is((select count(*) from cron.job_run_details where command like 'aud08 %'), 4::bigint,
  'AUD-08: count-only mode deletes nothing');

select private.aud08_nightly(true);
select results_eq($$ select command from cron.job_run_details where command like 'aud08 %' order by 1 $$,
  $$ values ('aud08 edge'), ('aud08 new'), ('aud08 running') $$,
  'AUD-08: with deleting on, only runs that ended more than 30 days ago go; the 30-day edge and a running job stay');
select ok(exists (select from private.job_runs where job = 'wmt-aud08-cron-history' and ok and processed_rows >= 1 and started_at >= now()),
  'AUD-08: the run is recorded for the job health check, with how many rows it removed');
select is((select max_age from private.job_expectations where job = 'wmt-aud08-cron-history'), interval '1 hour',
  'AUD-08: the job health check expects it nightly');
select lives_ok($$ select private.aud08_purge_cron_history(true) $$, 'AUD-08: a second run with nothing left is harmless');

select * from finish();
rollback;
