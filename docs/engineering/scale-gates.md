# Capacity plan for 1,000 members

**13 December 2026 · L-02 · Planning only · Baseline 46b6075**

Hold the 1,000-member launch until the busiest hour passes on an approved, isolated environment. The observed staging timeouts during overlapping CI jobs show contention. They do not tell us how many members the system supports. All demand, capacity and cost figures below are projections. No hosted load run, purchase or settings change is authorized by this document.

## Decision for Muheez by 16 December

Start with a disposable local stack, synthetic data and local mail, push and payment sinks for **$0 incremental vendor spend**. Use it to validate the scripts and invariants. For provider performance, request a separate project and billing approval under [F-01](https://github.com/muheezokunade/wmt-v2/issues/254). Never direct the harness at shared staging, production or a paid endpoint under current instructions.

An illustrative 48-hour window on an existing Pro organization costs about **$0.99 Small** or **$3.95 Medium** for compute alone (48 × $0.0206 or $0.0822). Budget time for setup, baseline, repeat, a 24-hour soak and recovery. This assumes an available generator and existing organization, no additional subscription, no external delivery and no overages. A separate Pro organization starts at $25/month. Confirm project billing lifetime, generator, storage and egress charges and a total spend ceiling before authorizing any hosted work. Stop on unexpected billing or loss of isolation. Project disposal needs separate approval.

## What will fail first

| Path | Current constraint | Launch check |
| --- | --- | --- |
| Sign-in | [Auth settings](../../supabase/auth.json) allow 100 emails/hour. A 1,000-code hour needs 10 times that even before retries. Resend Free allows only 100/day. | Muheez confirms the plan under F-06. For 20% retry headroom, verify at least 1,200 sends/hour and sufficient daily, monthly and burst allowance. Leave STAGING_EMAILS_PER_HOUR unset until approved. Separately verify delivery to approved test inboxes. A provider acceptance response cannot prove arrival. |
| Daily close | [Heartbeat schedule](../../supabase/migrations/20270221101000_f07_heartbeat.sql) runs every 15 minutes. A missed invocation consumes the entire deadline. | Measure from the actual Lagos cutoff to the last committed close. About 1.12 completed members/s sustained over 900 seconds, more with startup delay. Validate bounded batches and catch-up under F-03 before relying on them. |
| Reminders | [Sender](../../workers/notify/src/sender.ts) claims 200 every five minutes. A burst of 1,000 needs five full claims with no retries. | Require the oldest due item to drain within one interval. Check F-02, Worker CPU, wall time, subrequests, push subscriptions per member and retries before raising concurrency. |
| Renewals | [Payments](../../workers/payments/src/renewals.ts) claims 20 every five minutes. At most 240 claims/hour, so a simultaneous 1,000 needs 50 full runs. | Measure age of oldest due renewal, retries and duplicate protection. Model actual due-time distribution. Use local synthetic responses and never charge a card. |
| Database | Small lists 90 DB connections and 400 pooler clients with a default pool of 15. A browser session is not a dedicated DB connection. | Use the API for member traffic. Inspect pool waits, active backends, disk IO budget, locks and slow statements separately. Keep direct maintenance traffic apart from pooled request traffic. |

## Acceptance run after approval

1. Record commit, schema, fixture seed, Space distribution, runner capacity, plan, limits, pool configuration, cron cadence and backup window. Test F-12, D-03, D-08, PAY-04 and MG-06a prerequisites. Isolate 1,000 synthetic members in the Lagos timezone. Disable all external delivery and use test-only payment fixtures.
2. Replay 22:30–23:30 Lagos (21:30–22:30 UTC). Exercise sign-in, Today reads, concurrent ticks and manual closes. Hold a cohort open through the 23:00 lock and record the count due. Include a separate worst case with all 1,000 due together. Exercise notifications and renewal queues during the same period. Keep intentional invalid requests in a separate scenario.
3. Pass only with **zero unexpected errors**, **p95 below 1,000 ms separately for Today and ticks**, all due days closed exactly once by 23:15, no post-lock ticks accepted, no duplicate debits or messages and every requested code accounted for. Require a distinct approved delivery proof for actual inbox arrival. Retain counts and latency only, never codes or addresses.
4. Report p50/p95/p99 by operation, throughput, business rejections, infrastructure failures, queue age, CPU, memory, storage growth, IO, pool use and time to recover. Compare the same seed and arrival schedule before and after changes. Reject results if the generator saturates. Link anonymized results and recommended settings on [#27](https://github.com/muheezokunade/wmt-v2/issues/27) for independent review.

Before launch, verify Sentry error capture and UptimeRobot alert delivery to approved operators, plus F-07 late-job alerts. Test recovery from an encrypted backup in isolation under the [backup runbook](../runbooks/backups.md). Record actual recovery time and data gap. If a daily recovery point is inadequate, obtain approval for point-in-time recovery and a restore drill. Supabase lists PITR from $100/month, additional to the table.

## Growth decisions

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
