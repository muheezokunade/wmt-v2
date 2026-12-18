-- AUD2-07b (re-audit, #27, 18 Dec): Muheez approved switching the nightly clean-up from count-only to deleting,
-- for job-log entries older than 30 days only, never member data. This runs the two scheduled commands exactly
-- as pg_cron has them and checks what is left. All fixtures roll back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(13);

select is((select command from cron.job where jobname = 'wmt-a06-prune'), 'select private.a06_nightly(true);',
  'AUD2-07b: the A-06 clean-up is scheduled to delete');
select is((select command from cron.job where jobname = 'wmt-aud08-cron-history'), 'select private.aud08_nightly(true);',
  'AUD2-07b: the pg_cron history clean-up is scheduled to delete');

-- Job receipts: 31 days old, exactly 30, and 1 day.
insert into private.job_expectations (job, max_age) values ('aud2_07b_fixture', interval '1 day');
insert into private.job_runs (job, started_at, finished_at, ok)
select 'aud2_07b_fixture', now() - age, now() - age, true
  from (values (interval '31 days'), (interval '30 days'), (interval '1 day')) v (age);

-- pg_cron run history: 31 days, exactly 30, 8 days, and one still running that started 40 days ago.
insert into cron.job_run_details (jobid, runid, job_pid, database, username, command, status, return_message, start_time, end_time)
select 0, 900100000 + n, 0, 'postgres', 'postgres', 'aud2_07b ' || k, s, null, now() - st, now() - en
  from (values (1, 'old', 'succeeded', interval '31 days', interval '31 days'),
               (2, 'edge', 'succeeded', interval '30 days', interval '30 days'),
               (3, 'week', 'succeeded', interval '8 days', interval '8 days'),
               (4, 'running', 'running', interval '40 days', null)) v (n, k, s, st, en);

-- Member data and payment records that the old A-06 deleting mode would have touched.
insert into auth.users (id, email) values (md5('aud2-07b-user')::uuid, 'aud2-07b@example.test');
insert into public.spaces (id, slug, name) values (md5('aud2-07b-space')::uuid, 'aud2-07b-test', 'AUD2-07b');
insert into public.notifications (space_id, user_id, kind, title, body, dedupe_key, push_status, email_status, created_at)
values (md5('aud2-07b-space')::uuid, md5('aud2-07b-user')::uuid, 'system', 'Fixture', 'Fixture', 'aud2-07b-old',
        'sent', 'off', now() - interval '60 days');
insert into public.webhook_events (event, event_key, signature_ok, payload, received_at, processed_at, retry_after)
values ('charge.success', 'aud2-07b:old', true, '{"test":1}', now() - interval '200 days', now() - interval '180 days', null);
insert into public.audit_log (action, created_at) values ('aud2_07b.fixture', now() - interval '10 years');

-- Run both nightly jobs exactly as scheduled.
do $$ begin execute (select command from cron.job where jobname = 'wmt-a06-prune'); end $$;
do $$ begin execute (select command from cron.job where jobname = 'wmt-aud08-cron-history'); end $$;

select results_eq($$ select finished_at from private.job_runs where job = 'aud2_07b_fixture' order by finished_at $$,
  $$ values (now() - interval '30 days'), (now() - interval '1 day') $$,
  'AUD2-07b: job receipts older than 30 days are gone; the 30-day edge and newer ones stay');
select results_eq($$ select command from cron.job_run_details where command like 'aud2_07b %' order by 1 $$,
  $$ values ('aud2_07b edge'), ('aud2_07b running'), ('aud2_07b week') $$,
  'AUD2-07b: pg_cron runs that ended more than 30 days ago are gone; the edge, a week-old run and a running job stay');
select is((select count(*) from public.notifications where dedupe_key = 'aud2-07b-old'), 1::bigint,
  'AUD2-07b: members'' notifications are untouched, even 60 days old');
select is((select payload from public.webhook_events where event_key = 'aud2-07b:old'), '{"test":1}'::jsonb,
  'AUD2-07b: payment webhook payloads are untouched');
select is((select count(*) from public.audit_log where action = 'aud2_07b.fixture'), 1::bigint,
  'AUD2-07b: the audit log is untouched');
select is((select count(*) from auth.users where id = md5('aud2-07b-user')::uuid), 1::bigint,
  'AUD2-07b: the member is untouched');
select ok(exists (select from private.job_runs where job = 'wmt-a06-prune' and ok and processed_rows >= 1 and started_at >= now()),
  'AUD2-07b: the A-06 run is recorded with how many job receipts it removed');
select ok(exists (select from private.job_runs where job = 'wmt-aud08-cron-history' and ok and processed_rows >= 1 and started_at >= now()),
  'AUD2-07b: the pg_cron history run is recorded with how many runs it removed');

-- The member-data part of A-06 is still there, but only by asking for it by name, and only members can't call it.
select ok(not has_function_privilege('authenticated', 'private.a06_prune(boolean,boolean)', 'execute')
      and not has_function_privilege('anon', 'private.a06_nightly(boolean,boolean)', 'execute')
      and not has_function_privilege('service_role', 'private.a06_prune(boolean,boolean)', 'execute'),
  'AUD2-07b: members, anon and the service key can''t call the clean-up');
select is(private.a06_prune(false), 0::bigint,
  'AUD2-07b: in count-only mode with nothing old left, the job-log clean-up counts nothing');
select ok(private.a06_prune(false, true) >= 2,
  'AUD2-07b: counting the member data too has to be asked for, and finds the old notification and payload');

select * from finish();
rollback;
