# Nightly database retention

At 04:25 UTC, pg_cron runs `wmt-a06-prune`. It starts in count-only mode.
Check the job command in `cron.job` before interpreting `private.job_runs.processed_rows`.
With `private.a06_nightly(false)` the count is the eligible batch size.
With `private.a06_nightly(true)` it is the number of affected records.

Only after Muheez approves deletion for the specific environment, the database
owner can change the named job command to the second form using `cron.alter_job`.
Restore the first form to stop further pruning. Recheck the command after restoring a backup.

| Record | Eligibility | Nightly maximum |
| --- | --- | ---: |
| Notification | More than 30 days old, no queued email or queued/in-flight push | 10,000 |
| Webhook | Processed more than 90 days ago, no retry due | 10,000 payloads only |
| Job receipt | Finished more than 14 days ago | 20,000 |

Replay keys, payment records and audit history remain. A failed batch rolls back.
Check F-07 for failed or late receipts and investigate consecutive capped runs.
Retry at the next tick. A mode change cannot recover removed data.
