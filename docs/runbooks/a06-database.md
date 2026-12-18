# Nightly database retention

**Since AUD2-07b (18 Dec 2026), both nightly clean-ups delete.** Muheez approved deleting job-log entries
older than 30 days; members' data is never deleted by a scheduled job.

At 04:25 UTC, pg_cron runs `wmt-a06-prune` as `private.a06_nightly(true)`: it deletes job receipts
(`private.job_runs`) that finished more than 30 days ago, at most 20,000 a night.
Check the job command in `cron.job` before interpreting `private.job_runs.processed_rows`:
with `(false)` the count is the eligible batch size, with `(true)` it is the number of rows removed.

Notifications and webhook payloads are only touched when the second argument, `p_member_data`, is true,
and nothing schedules that. Turning it on needs Muheez's own yes and a new migration.

| Record | Eligibility | Nightly maximum | Scheduled |
| --- | --- | ---: | --- |
| Job receipt | Finished more than 30 days ago | 20,000 | Deleted |
| Notification | More than 30 days old, no queued email or queued/in-flight push | 10,000 | Never (`p_member_data` only) |
| Webhook | Processed more than 90 days ago, no retry due | 10,000 payloads only | Never (`p_member_data` only) |

## pg_cron run history (AUD-08)

At 04:35 UTC, pg_cron runs `wmt-aud08-cron-history` as `private.aud08_nightly(true)`: it deletes the runs in
`cron.job_run_details` that ended more than 30 days ago (at most 50,000 a night). Running jobs are never touched.

## Stopping the deletes

To go back to count-only, the database owner sets the commands back with `cron.alter_job`:
`select private.a06_nightly(false);` and `select private.aud08_nightly(false);`.
Recheck the commands after restoring a backup.

Replay keys, payment records and audit history remain. A failed batch rolls back.
Check F-07 for failed or late receipts and investigate consecutive capped runs.
Retry at the next tick. A mode change cannot recover removed data.
