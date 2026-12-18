-- AUD-05: a day of the Workers' own timetable never looks late, and a stopped or failing one does.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(9);

delete from private.job_runs;
update private.job_expectations set expected_since = '2099-01-01';
-- What each Worker does, minute by minute (workers/payments/src/index.ts jobAt, workers/notify, workers/watchdog).
insert into private.job_runs (job, started_at, finished_at, ok)
select x.job, m, m + interval '20 seconds', true
  from generate_series(timestamptz '2099-01-04 00:00+00', timestamptz '2099-01-05 06:00+00', interval '1 minute') m
  cross join lateral (select extract(minute from m at time zone 'UTC')::int as mi, extract(hour from m at time zone 'UTC')::int as h) c
  cross join lateral (values ('notify_sender', true), ('watchdog', mi % 5 = 0),
    ('payments_reconcile', h = 0 and mi = 32), ('payments_webhook_retries', mi % 5 = 0), ('payments_renewals', mi % 5 = 1),
    ('payments_pending_sweep', mi % 5 in (2, 3, 4) and not (h = 0 and mi = 32))) x(job, due)
 where x.due;
create function pg_temp.worker_jobs(p_at timestamptz) returns text language sql as $$
  select coalesce(string_agg(job || ' ' || state, ', ' order by job), 'none') from private.job_health(p_at)
   where job in ('notify_sender', 'watchdog') or job like 'payments\_%' $$;

select is((select count(*)::int from generate_series(timestamptz '2099-01-05 01:00+00', timestamptz '2099-01-05 05:55+00', interval '1 minute') at
            where pg_temp.worker_jobs(at) <> 'none'), 0, 'AUD-05: on time all through a normal day, at every minute');
select is(pg_temp.worker_jobs('2099-01-05 06:07+00'), 'notify_sender late', 'AUD-05: the sender stops: late after 5 minutes');
select is(pg_temp.worker_jobs('2099-01-05 06:30+00'), 'notify_sender late, payments_pending_sweep late, payments_renewals late, payments_webhook_retries late, watchdog late',
  'AUD-05: every Worker stopped: each one is named, the watchdog too');

insert into private.job_runs (job, started_at, finished_at, ok, error_code)
values ('payments_renewals', '2099-01-05 05:51+00', '2099-01-05 05:51:30+00', false, 'FAILED'), ('payments_renewals', '2099-01-05 05:52+00', '2099-01-05 05:52:30+00', false, 'FAILED');
select is(pg_temp.worker_jobs('2099-01-05 05:54+00'), 'payments_renewals failing', 'AUD-05: two failed runs in a row are a problem, though an earlier one worked');

select lives_ok($$ select public.record_job_run('watchdog', now(), true) $$, 'AUD-05: the watchdog''s own receipt is accepted');
select lives_ok($$ select public.record_job_run('notify_sender', now(), false, 'FAILED') $$, 'AUD-05: and a failed run''s');
select ok(not has_function_privilege('authenticated', 'public.record_job_run(text,timestamptz,boolean,text,bigint)', 'execute')
      and not has_function_privilege('anon', 'public.read_job_health()', 'execute'), 'AUD-05: members can do neither');
select is((select state from private.job_health('2099-01-05 06:10:20+00') where job = 'watchdog'), null::text,
  'AUD2-02: a ten-minute-old receipt is still on time');
select is((select state from private.job_health('2099-01-05 06:10:21+00') where job = 'watchdog'), 'late',
  'AUD2-02: a stopped watchdog is late one second later');
select * from finish();
rollback;
