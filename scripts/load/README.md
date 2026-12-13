# F-01 local launch rehearsal

Use **F-01 local launch rehearsal** in Actions on a fresh runner. The workflow also runs on PRs that touch this harness. No environment or external service credentials are needed. The runner is disposable. Do not point this at an existing project. It seeds a dedicated local database and disables its scheduler to avoid wall-clock jobs racing the fixture clock.

The test starts a loopback HTTP adapter with 24 database connections and k6 with 1,000 virtual users per phase. The adapter sets transaction-local synthetic identity and the authenticated role before calling the real database functions. It does not implement sign-in or PostgREST. Every request has a fixed local target and redirects are disabled.

| Lagos rule clock | Work and evidence |
| --- | --- |
| 22:30 and 22:59 | 1,000 Today reads then a tick per member. Compare **each** p95 against 1,000 ms. A slow p95 is a capacity finding even if correctness checks pass. |
| 23:00 | Race late ticks with day close and queue claims. Require 1,000 day_locked rejections, 900 perfect and 100 missed results and completion within 15 minutes. |
| 23:15 and 23:30 | Two concurrent bail-out attempts per missed reflection. Require one success, one not_open and exactly one 100-coin debit per affected member. Read Today again. |

The clock advances between operations. This is a burst at each checkpoint, not an hour-long soak. Queue claims run in successive 200-notification and 20-renewal batches without waiting five minutes. A claim is not a send or charge. No notification delivery, external payment, auth-provider throughput, hosted disk performance or real cron delay is measured. Treat any failed invariant or missing phase as an incomplete run. Record the head SHA and Actions link on #27. The broader 10k, multi-Space, upload, endurance and recovery scenarios in #254 remain separate.
