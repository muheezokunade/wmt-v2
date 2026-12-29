# Capacity plan for 1,000 members

See the [F-15 monthly budget and alert thresholds](f15-cost.md) for the $0 and $10 cases and modeled usage charges.
**17 December 2026 · Production is on Supabase Pro; staging stays on Free; every Worker is on Workers Free.** Muheez moved production (`hnrqxljywcecfucvtyrh`) into the paid organisation, Micro compute, on 15 December at 19:56 Lagos. Daily backups are on, and the first backup and restore test passed ([go-live note on #27](https://github.com/muheezokunade/wmt-v2/issues/27), run [49627281609](https://github.com/muheezokunade/wmt-v2/actions/runs/49627281609)). Set `A06_PRODUCTION_PLAN=pro` so the capacity check uses the Pro thresholds. No load tests on either hosted project.

The two plans that rest on these limits, both signed off by Muheez on 18 Dec 2026, are [1 February renewals](../launch/renewals-1-feb.md) and [sign-in within 100 emails a day](../launch/sign-in-plan.md).

## Storage and traffic thresholds

| Project | Database | Uncached egress | Compute and connections |
| --- | --- | --- | --- |
| Staging Free | 500 MB, alert at 350 MB | 5 GB/month, review at 3.5 GB | Nano, shared CPU, up to 0.5 GB RAM, 60 direct connections and 200 pooler clients |
| Planned production Pro | 8 GB included, review at 5.6 GB | 250 GB/month, review at 175 GB | Micro, 1 GB RAM, 60 direct connections and 200 pooler clients |

The additional Micro project is about $10/month on an existing paid organisation if its compute credit is already used. Allowances such as egress are shared across the organisation. Pro adds daily backups. Point-in-time recovery stays off. The transfer changes the disk allowance without increasing either connection ceiling. At 1,000 simultaneous members, a 24-connection local pool can serve 24 database requests at once, with up to 976 waiting if every member requests work at the same instant. The [first local run](https://github.com/muheezokunade/wmt-v2/pull/326#issuecomment-7670172056) took 1.02 s for Today and 1.01 s for ticks at p95. Recheck against realistic history before sizing compute.

**Projection.** At the audit assumption of 5,000 bytes per member per day, 1,000 active members add 5 MB/day before pruning. Starting empty on 1 January 2027, Free would reach 350 MB on 12 March and 500 MB on 11 April. With 100 MB already imported those dates move to 20 February and 22 March. Recalculate as current date plus rounded-up (threshold bytes minus measured size) / daily growth. Index growth, churn and actual imports can shift the dates. At the same rate an empty 8 GB allocation lasts about 1,600 days. Reassess at 70% before buying anything.

The [daily capacity check](../../.github/workflows/a06-usage.yml) runs on main at 05:41 UTC. Production reads only database size and aggregate network metrics. Staging also counts retention candidates. The jobs use separate caches. After the transfer is confirmed, set the production environment variable `A06_PRODUCTION_PLAN` to `pro` for the Pro thresholds. Until then the default is Free. This variable only selects alert thresholds. Run **A-06 capacity** manually on main for a spot check. Only scheduled runs save a baseline.

Each job checks the database threshold on its first run. It compares two network transmit counters over 12–48 hours and projects 30 days from the actual elapsed time. Missing metrics fail the check. First samples, resets and cache eviction require a fresh baseline. A threshold breach fails the Actions job. Only aggregate counters are cached.

**Billing check.** Database network traffic includes internal transfers and omits some hosted services. Check [organisation Usage](https://supabase.com/dashboard/org/_/usage) daily during beta for actual cached and uncached egress, each with its own allowance. [Supabase gateway logs](https://supabase.com/docs/guides/platform/manage-your-usage/egress) omit response bytes. Record the period and totals on #27 without identifiers. At 70% investigate large downloads, retries and overlapping backups. Avoid more CI reruns until usage stabilizes.

The check counts settled notifications older than 30 days, completed webhook payloads older than 90 days and job runs older than 14 days. This inventory removes no data. Keep audit logs, financial records, webhook deduplication keys and unresolved retries. Deletion requires Muheez’s approval. No R2 history archive is planned.

Workers Free allows 100,000 requests a day, **10 ms of CPU per invocation (HTTP or cron)**, **50 outside requests (subrequests) per invocation** and 5 cron triggers per account, shared by staging and production ([Cloudflare limits](https://developers.cloudflare.com/workers/platform/limits/)). At 1,000 active members that is at most 100 dynamic requests per member per day before background activity and other account traffic. Static assets are excluded. Workers Paid ($5 a month for the account) raises these to 10,000 subrequests and 30 seconds of CPU per cron run.

### The reminder sender today (F-02)

**18 Dec 2026, AUD-03.** [Isolated staging drill](https://github.com/muheezokunade/wmt-v2/actions/runs/50320532448/job/155221912539) at `d58470a` delivered **80/80** synthetic reminders in **9 ticks** (480.353 seconds first to last). All **27/27** invocations reported CPU. The maximum was **8 ms** against the 10 ms Free limit. The drill measured encryption and delivery to a fake sink, excluding database calls, email and phone delivery. The hosted 1,000-reminder case remains unmeasured.

**First beta night.** Watch `notify_sender` in job health, the oldest queued reminder and Cloudflare's CPU graph. If any production invocation reaches **9 ms**, alert the Reviewer and lower [`PUSHES_PER_RUN`](../../workers/notify/src/extraRuns.ts) from three to two through a reviewed change. Adjust the [device selection](../../supabase/migrations/20270221690000_aud03_recent_devices.sql) for a four-request budget in the same rollout so members with three or more devices still receive reminders. Update the drill offsets, timing and CPU coverage tests, then verify on staging before rollout.

[#478](https://github.com/muheezokunade/wmt-v2/pull/478) allows three pushes per invocation plus one claim and one report. [#565](https://github.com/muheezokunade/wmt-v2/pull/565) selects the three newest registrations and logs only the omitted count. A scheduled tick includes the initial invocation and up to three extra invocations. The drill uses only the three extra invocations.

| Single-device capacity at full batches | Pushes per tick | Ticks for 80 | Ticks for 1,000 |
| --- | ---: | ---: | ---: |
| Scheduled sender (estimate) | 12 | 7 | 84 |
| Isolated drill | 9 | 9 measured | 112 estimated |

### Salah alerts at a prayer's minute (SALAH-QUEUE, not yet measured)

Salah alerts all fall due in the same minute for a city, so the sender above would need about 13 minutes for 150 devices. The Reviewer's aim is **150 devices within 3 minutes**, still on the free plan (#830, 27 Dec 01:12). With salah alerts due, the cron's minute puts one "run once" message on the Cloudflare queue `wmt-salah-runs` for every three devices, up to 60. The database counts them (`salah_fanout`) and keeps the day under 2,000 messages, about 6,000 of the free plan's 10,000 operations. Each queued invocation does one ordinary run of three, so its CPU is the 8 ms above. At most 10 run at once (`max_concurrency`), so the database sees at most 10 claims together. Locally, with 1,000 alerts waiting, a claim took 4 to 8 ms. Meanwhile the cron's own run takes the other notices first. No queue, or an error from it, means the minute runs exactly as before.

**The proof:** Staging jobs › `notify-drill` › **150**. It passes only if every synthetic device is delivered within 3 minutes of being queued, none twice, and no queued run reaches 9 ms (`scripts/staging/drill/verify-queue.jq`). If the deploy key can't make the queue, the deploy leaves the queue out and warns: the key needs the account permission for Queues (Edit).

## What we can prove for $0

Run [F-01](https://github.com/muheezokunade/wmt-v2/issues/254) on a fresh GitHub Actions runner in the public repository. The [workflow](../../.github/workflows/f01-local.yml) starts a local Supabase database. The [harness](../../scripts/load/README.md) replays a compressed Lagos hour with 1,000 synthetic members. Its report measures local database paths, locks, claims and ledger integrity. It cannot establish hosted capacity or delivery time.

Stay on existing free allowances. Prefer Google sign-in, stagger onboarding and keep email requests within the remaining daily and monthly quotas. On Resend Free, even 1,000 first attempts would need at least ten days at 100/day with zero retries or other sends. Do not promise 1,000 email sign-ins in an hour. If the required capacity is unavailable, hold expansion. Do not raise an hourly limit to compensate for a daily cap.

No load on shared staging, production or a paid service. No live messages, charges, purchases or new infrastructure. The table below models alternatives beyond the planned Micro transfer. Any further spend requires approval.

## What will fail first

| Path | Current constraint | Launch check |
| --- | --- | --- |
| Sign-in | [Auth settings](../../supabase/auth.json) allow 100 emails/hour. A 1,000-code hour needs 10 times that even before retries. Resend Free allows only 100/day. | If funded later, for 20% retry headroom verify at least 1,200 sends/hour and sufficient daily, monthly and burst allowance. Leave STAGING_EMAILS_PER_HOUR unset until approved. Separately verify delivery to approved test inboxes. A provider acceptance response cannot prove arrival. |
| Daily close | [Heartbeat schedule](../../supabase/migrations/20270221101000_f07_heartbeat.sql) runs every 15 minutes. A missed invocation consumes the entire deadline. | Measure from the actual Lagos cutoff to the last committed close. About 1.12 completed members/s sustained over 900 seconds, more with startup delay. Validate bounded batches and catch-up under F-03 before relying on them. |
| Reminders | Up to 12 device pushes per scheduled minute. The [80-reminder drill](#the-reminder-sender-today-f-02) peaked at 8 ms CPU. | Check the oldest due reminder against the lock deadline. Reduce the batch at 9 ms. |
| Renewals | [Payments](../../workers/payments/src/renewals.ts) has one cron a minute, and renewals get minutes 1, 6, 11… (12 runs an hour), 20 each by default (max 24). That's 240 an hour, so 1,000 due at once take about 4 hours 5 minutes (3 hours 25 at 24). Members keep access while they wait: nothing changes until a charge is missed. | See the [1 February renewals plan](../launch/renewals-1-feb.md). Measure the oldest due renewal's age (`payment_queue_age`), retries and duplicate protection. Use local synthetic responses and never charge a card. |
| Payments claim sizes | AP-08 ([#296](https://github.com/muheezokunade/wmt-v2/issues/296)): [limits.ts](../../workers/payments/src/limits.ts) sets each claim size from `RENEWALS_BATCH_SIZE` (default 20, max 24), `RETRIES_BATCH_SIZE` (default 15, max 16) and `SWEEP_BATCH_SIZE` (default 20, max 24). Each max is the most a run can claim and stay inside Workers Free's 50 subrequests. Every run logs `payments_job` with its claim size, how many it claimed, the oldest due item's wait (`payment_queue_age`) and its duration. | Raise capacity as a config change only up to the max. Above it, move to a paid Workers plan or spend fewer subrequests per item, then change the budget in `limits.ts` and its tests. Read queue age from the `payments_job` logs. |
| Database | Micro lists 60 DB connections and 200 pooler clients with a default pool of 15. A browser session is not a dedicated DB connection. | Use the API for member traffic. Inspect pool waits, active backends, disk IO budget, locks and slow statements separately. Keep direct maintenance traffic apart from pooled request traffic. |

## Acceptance run after approval

1. Record commit, schema, fixture seed, Space distribution, runner capacity, plan, limits, pool configuration, cron cadence and backup window. Test F-12, D-03, D-08, PAY-04 and MG-06a prerequisites. Isolate 1,000 synthetic members in the Lagos timezone. Disable all external delivery and use test-only payment fixtures.
2. Replay 22:30–23:30 Lagos (21:30–22:30 UTC). Exercise sign-in, Today reads, concurrent ticks and manual closes. Hold a cohort open through the 23:00 lock and record the count due. Include a separate worst case with all 1,000 due together. Exercise notifications and renewal queues during the same period. Keep intentional invalid requests in a separate scenario.
3. Pass only with **zero unexpected errors**, **p95 below 1,000 ms separately for Today and ticks**, all due days closed exactly once by 23:15, no post-lock ticks accepted, no duplicate debits or messages and every requested code accounted for. Require a distinct approved delivery proof for actual inbox arrival. Retain counts and latency only, never codes or addresses.
4. Report p50/p95/p99 by operation, throughput, business rejections, infrastructure failures, queue age, CPU, memory, storage growth, IO, pool use and time to recover. Compare the same seed and arrival schedule before and after changes. Reject results if the generator saturates. Link anonymized results and recommended settings on [#27](https://github.com/muheezokunade/wmt-v2/issues/27) for independent review.

Before launch, verify Sentry error capture and UptimeRobot alert delivery to approved operators, plus F-07 late-job alerts. Test recovery from an encrypted backup in isolation under the [backup runbook](../runbooks/backups.md). Record actual recovery time and data gap. If a daily recovery point is inadequate, hold launch for a recovery decision. Supabase lists PITR from $100/month, additional to the table.

## Optional upgrades if funding becomes available

The following are candidate configurations for comparison, **not measured limits**. Size up only when measurements justify it. Proposed review triggers at every stage are CPU or pool utilization above 70% for 15 minutes, RPC p95 above 500 ms for 15 minutes, a job consuming half its interval, or backlog age above one interval. Check query plans, lock contention, overlapping backups and batching before buying compute. Repeat the same workload after a change. Hold expansion on any failed acceptance check.

| Active members | Candidate Supabase Pro compute / Workers / transactional mail | USD/month subtotal | Evidence required before expanding |
| ---: | --- | ---: | --- |
| 30 | Micro / Free / Free | 25 | Confirm actual email volume stays below daily limits, no IO warnings and a working restore. |
| 1,000 | Small / Paid / Pro | 55 | Pass the 23:00 run and email proof above. Repeat on Medium if DB pressure persists. |
| 10,000 | Medium / Paid / Pro | 100 | Test at least three Spaces, measure the busiest Space separately and check cross-Space isolation and queue fairness. |
| 100,000 | Large / Paid / Scale | 238 | Rehearse spike recovery and a 24-hour soak. Recheck storage growth, pool waits and billing thresholds. |
| 1,000,000 | XL / Paid / Scale | 4,235 | Require measured saturation and recovery curves, restored data verification and vendor quota confirmation before committing to a tier. |

### How to reproduce the monthly estimate

Single project, USD list prices consulted 13 December 2026. Assume one monthly active user per member and 1.2 transactional emails per active member per month. Verify peak hour separately. Use $25 Pro plus approximate compute ($10/$15/$60/$110/$210 respectively), less one $10 credit. Add $0.00325 per MAU above 100,000. Add $5 for paid Workers, then email. Resend Pro includes 50,000 for $20. Scale includes 100,000 for $90 with extra mail modeled at $0.90 per 1,000. At 1M the subtotal is $225 base database + $2,925 MAU + $5 Workers + $1,080 email.

These subtotals exclude other projects, taxes, processor fees, monitoring, backup storage, PITR and variable traffic. For [F-15](https://github.com/muheezokunade/wmt-v2/issues/268), add excess Supabase disk ($0.125/GB above 8 GB), file storage ($0.0213/GB above 100 GB), uncached egress ($0.09/GB above 250 GB) and cached egress ($0.03/GB above 250 GB). Model voice-note GB as uploads/day × mean bytes × retention days ÷ 1 billion. Add paid Worker usage above 10M requests and 30M CPU ms per month at $0.30 and $0.02 per extra million respectively. Verify account-level shared allowances and actual billing alerts with Reviewer.

List prices come from [Supabase pricing](https://supabase.com/pricing), [compute and pool sizes](https://supabase.com/docs/guides/platform/compute-and-disk), [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [Resend pricing](https://resend.com/pricing).
