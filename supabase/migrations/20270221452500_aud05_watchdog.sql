-- AUD-05 (#27, 17 Dec): the watchdog Worker asks read_job_health() every 5 minutes and emails Muheez, through Sentry,
-- when a scheduled job is late, missing or failing. The notify and payments Workers now leave a receipt after each run.
--
-- 1. How long each Worker job may go without a good run. The old limits were shorter than the jobs' own gaps (A-03:
--    one payments job a minute), so a healthy job would have been called late all day:
--      payments_pending_sweep    runs 3 minutes in every 5, so up to 4 minutes apart
--      payments_webhook_retries  every 5 minutes
--      payments_renewals         every 5 minutes
--    Each now allows two runs to be missed. notify_sender runs every minute and keeps its 5.
-- 2. The watchdog is on the list too, so the check GitHub runs (job-health.yml) notices when the watchdog stops.
--    Nothing is asked of a job before it has had time to run once (expected_since, 20270221270000).
update private.job_expectations set max_age = interval '10 minutes' where job = 'payments_pending_sweep';
update private.job_expectations set max_age = interval '16 minutes' where job in ('payments_webhook_retries', 'payments_renewals');
insert into private.job_expectations (job, max_age) values ('watchdog', interval '16 minutes');
