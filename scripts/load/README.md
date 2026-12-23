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

## L-02 phase 2: arrivals over 30 minutes at production's connection count

The burst above starts all 1,000 members in the same second, so most of its p95 is waiting for a database connection. Phase 2 keeps the same members, history and checks, but sets `LOAD_POOL=15` (Supavisor's transaction pool on Micro, the planned production size in [scale gates](../../docs/engineering/scale-gates.md)) and `SPREAD_MINUTES=30`, so each member opens Today and ticks at some point between 22:30 and 22:59 in real time:

- `ARRIVALS=rush` (default): arrivals rise from none at the start to twice the average rate at the lock.
- `ARRIVALS=even`: the same number each minute.
- `SPREAD_MINUTES=0` with `LOAD_POOL=15`: the one-second burst again, at 15 connections, for comparison.

The workflow runs all three as the "L-02 phase 2" jobs. Besides the overall p95, it prints the p95 for each five-minute window (`by window`), so the busiest minutes before the lock are visible. The 23:00 close and the 23:15–23:30 checks run as before. Like phase 1, it measures database work through a local adapter, not PostgREST, sign-in, the hosted pooler or a phone's network.

## LAUNCH-NIGHT-200: sign-ups open on Goal-Setting Night

`scripts/load/launch-night-200.sh [AT] [NEW] [OLD] [SPREAD]` makes a throwaway local Postgres with every migration and made-up people only. 80 members are already in (they joined the day before). Then 200 newcomers join, each on its own connection, over `SPREAD` seconds (0 means all at once), while the 80 tick. `AT` is the Lagos time they join: `2030`, `2320` or `0010`. It then runs the 11pm close until nothing is left and the newcomers' first morning tick. It prints each call's median, 95th percentile and slowest time, every error, and anyone left without an active place, a trial after their first tick, or a spot on the admin's Members list to be put in a family. Nothing is sent and nothing reaches staging or production.
