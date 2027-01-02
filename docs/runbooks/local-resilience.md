# F-17 local resilience harness

Run `npm exec -- vitest run scripts/resilience/f17-scenarios.test.mjs --reporter=verbose` from this checkout. Each scenario intercepts fetch before invoking the genuine local Worker handler. The fake has no fallback transport, and unexpected URLs fail closed. Existing repository PR preview CI may run independently; the harness never targets it. No environment credential, outbound request, load, or shared-service interruption is required.

| Fault | Observed in this harness | Data and recovery | Still open |
|---|---|---|---|
| DB transport drops on Files health | Files liveness stays HTTP 200, but `db_key` is false; no storage touched. | No file mutation; status Boolean is the dependence signal. | A status-code-only alarm would miss this. F-07 readiness and external alert evidence remain separate. No UI or elapsed recovery check. |
| DB transport drops on notification claim | The sender rejects before any push or delivery report. | No fixture send or acknowledgment; a later successful scheduler claim is expected, not measured here. | Lost-send/report retry, delivery deduplication and actual queue age need separate evidence. |
| Payment provider unavailable | No application write; fixture remains pending. | Mock provider recovery permits one application; an immediate replay does nothing. | No independent gateway/real browser timing; no actual payment or charge. |
| Unexpected request | Local router refuses immediately without making a request. | No external changes. | This is a harness isolation check, not a claim about deployment security. |

## Interrupted work

The F-17 workflow also runs the existing email, webhook and preview smoke regressions.
The Postgres job uses a fresh Supabase CLI database on a disposable runner with no hosted credentials.
Read elapsed times from the job. These measure local recovery, excluding scheduler delay and operator response.

| Fault | Member and data impact | Detection and recovery |
|---|---|---|
| Expired file session | No download link on HTTP 401. No storage access. | Renew credentials and retry. The second request succeeds in the fixture. |
| Email failure | Sign-in code unavailable or delivery uncertain. | The sign-in alert advises checking mail, Google or waiting. Manual retry. |
| Failed preview | Redirect, unavailable route or missing bundle can make navigation unusable. | Smoke exits unsuccessfully. Inspect and redeploy. No hosted deployment occurs in the test. |
| Report lost on push 101 of 401 | The Worker reports a failed tick but finishes the rest of its batch. One recipient may see a repeat. | With 15 per minute and a ten-minute lease, the model reclaims only the ambiguous row on minute 16. All 401 are acknowledged after 27 ticks, with 402 delivery attempts. |
| Connection exhaustion | The limited fixture role cannot start a second transaction. | Connection refusal then a successful probe after releasing the first connection. |
| Mid-migration error | A partial test table must never appear. | Transaction aborts on division by zero. Correct the migration before retrying. |
| Job disconnect before commit | The day and coin entry must both be absent. | Retry the transaction once and verify one of each. This simulates a client disconnect, not hosted job termination. |
| Duplicate or delayed payment event | A duplicate must not credit another period. A reversed payment must remain reversed when an earlier success arrives late. | Check RPC results and the stored status. Escalate any reopened payment to the payments owner for reconciliation. |
| The 11pm close cut halfway (connection killed, or the whole server crashed) | Nobody is half-paid: nothing from the cut run is saved. Members see the day still open until the next run. | The next run a minute later closes everyone. Coins, XP and balances match the rules for all 200 made-up members, and one more run adds nothing. |
| A second close starts while the first is running | None. The second leaves at once. | The first finishes. Each member is paid once. |

The Worker test models the claim clock. The Postgres job separately tests the real A-03 lease, claim limits and exhausted attempts.
It does not establish actual delivery or database retry timing. End-user recovery times,
external alerts and hosted provider recovery remain unmeasured.

## The 11pm close, cut halfway

`python3 scripts/resilience/close_cut.py` makes its own throwaway Postgres 16 with every migration and 200 made-up
members in buddy pairs. It holds the real job (`wmt-close-due-days`) after 100 of them, cuts it, and checks every
member's coins against totals worked out from the rules, not from the app's functions. It first proves that it
notices a coin paid twice and a lost coin.

Measured on a local machine on 30 December 2026, from the cut until everything was right again:

| Cut | Time |
|---|---|
| Connection killed | 1.2 s |
| Server crashed and restarted | 1.3 s |
| Second close at the same time | 0.6 s |

On the live system, add up to one minute, because the job runs once a minute, and for a crash the time Supabase takes to
restart the database. That last part can't be measured here. If the close keeps failing, the job watchdog raises it
(`read_job_health()`, checked every five minutes).
