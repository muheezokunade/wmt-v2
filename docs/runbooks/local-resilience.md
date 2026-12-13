# F-17 local resilience harness

Run `npm exec -- vitest run scripts/resilience/f17-scenarios.test.mjs --reporter=verbose` from this checkout. Each scenario intercepts fetch before invoking the genuine local Worker handler. The fake has no fallback transport, and unexpected URLs fail closed. Existing repository PR preview CI may run independently; the harness never targets it. No environment credential, outbound request, load, or shared-service interruption is required.

| Fault | Observed in this harness | Data and recovery | Still open |
|---|---|---|---|
| DB transport drops on Files health | Files liveness stays HTTP 200, but `db_key` is false; no storage touched. | No file mutation; status Boolean is the dependence signal. | A status-code-only alarm would miss this. F-07 readiness and external alert evidence remain separate. No UI or elapsed recovery check. |
| DB transport drops on notification claim | The sender rejects before any push or delivery report. | No fixture send or acknowledgment; a later successful scheduler claim is expected, not measured here. | Lost-send/report retry, delivery deduplication and actual queue age need separate evidence. |
| Payment provider unavailable | No application write; fixture remains pending. | Mock provider recovery permits one application; an immediate replay does nothing. | No independent gateway/real browser timing; no actual payment or charge. |
| Unexpected request | Local router refuses immediately without making a request. | No external changes. | This is a harness isolation check, not a claim about deployment security. |

**Existing evidence to reuse, not regressed here:** F-03 disposable tests cover a transaction interruption, failed batch, retry and duplicate prevention; F-05 checks real SQL period reversal and idempotency; F-13 checks failed preview responses. Hosted job termination, expired sessions, out-of-order provider events, managed email failure, DB pool saturation, real notification backlog, migration incompatibility and timed recovery are not covered by this slice. Record member UI, data integrity, detection, automatic vs manual recovery and timing per case when those are safely scoped. Never point this harness at staging or production.
