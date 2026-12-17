# F-01 local launch rehearsal

Use **F-01 local launch rehearsal** in Actions on a fresh runner. The workflow also runs on PRs that touch this harness. No environment or external service credentials are needed. The runner is disposable. Do not point this at an existing project. It seeds a dedicated local database and disables its scheduler to avoid wall-clock jobs racing the fixture clock.

The test starts a loopback HTTP adapter with 24 database connections and k6 with 1,000 virtual users per phase. The adapter sets transaction-local synthetic identity and the authenticated role before calling the real database functions. It does not implement sign-in or PostgREST. Every request has a fixed local target and redirects are disabled.

Each member has ten actions per month-long goal and 90 completed days at 8/10. This adds 90,000 day results and 720,000 historical ticks. The opening coin balance is synthetic. The seed does not replay historical financial or notification events. The old one-action p95 is not a like-for-like baseline. The adapter prints pool wait and RPC round-trip p95 separately, so neither number includes all the work captured by k6.

| Lagos rule clock | Work and evidence |
| --- | --- |
| 22:30 and 22:59 | 1,000 Today reads then a tick per member. Compare **each** p95 against 1,000 ms. A slow p95 is a capacity finding even if correctness checks pass. |
| 23:00 | Hold the first close transaction open while 200 devices sync their eighth tick made at 22:59:59. Then retry closing and drain queues. Require all 200 to be met, 700 perfect, 100 missed, all 1,000 fresh late ticks rejected and completion within 15 minutes. |
| 23:15 and 23:30 | For each of the 100 misses, attempt a reflection (100 coins) and donation (50 coins) concurrently against 120 coins. Hold one designated balance until PostgreSQL confirms both requests are waiting on the same lock chain. This leaves pool capacity for the second contender, even if the other members arrive first. Require one debit per member, no negative balances and no unexpected failures. Read Today again. |

The clock advances between operations. This is a burst at each checkpoint, not an hour-long soak. At the current Worker cap, claiming 1,000 reminders needs at least 67 invocations. Queue claims run in successive 15-notification and 20-renewal batches without waiting five minutes. A claim is not a send or charge. No notification delivery, external payment, auth-provider throughput, hosted disk performance or real cron delay is measured. Treat any failed invariant or missing phase as an incomplete run. Record the head SHA and Actions link on #27. The broader 10k, multi-Space, upload, endurance and recovery scenarios in #254 remain separate.

## Interpreting failures

A-01 counts missing 8/10 outcomes after a scheduler retry. Compare with the count of accepted offline ticks. F-04 counts overdrawn members and validates the number and distribution of debits. Both checks run before the final assertion. A red result is evidence of an unresolved race. Rerun the same workflow on the merged fixes before accepting either gate. The half-second overlap windows deliberately hold transactions open and are included in the reported elapsed time.
