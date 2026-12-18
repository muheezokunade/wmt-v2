# F-18 coin path review and nightly checker handoff

The proof in this PR is the read-only, aggregate coin and XP consistency check. It does **not** change balances, turn on a timed job, or declare the full financial review complete.

| Path | Current integrity boundary | Remaining review |
|---|---|---|
| Bail-out of a missed item | Item lock, ledger correction key, ledger and projection changed in one DB transaction. F-04 adds a balance-row guard and clean insufficient-coins result. | The balance lock gives a clean refusal. The deferred constraint on member_stats also rejects any transaction ending below zero (23514). |
| Pardon sponsorship | Membership/buddy checks, unique request, ledger debit and audit in one transaction. F-04 adds the common debit guard. | Check refusal/duplicate UX independently; do not infer assent from a debit. |
| Pardon grants and bail-out refunds | Source item/request identifies the ledger correction and prevents double credits; projection trigger applies inside that transaction. | Review out-of-order settlement independently; never silently repair the ledger. |
| Day and buddy rewards and corrections | The task/day record drives `private.settle`; source keys and correction rows reconstruct changes. | F-04 forgives only the spent shortfall, retains the full correction, and logs it. If the award is restored, the matching forgiveness is reversed to avoid a second payout. The migration stops on an existing negative balance. Investigate the ledger before retrying. Never clamp a balance or rewrite history. |
| XP and milestone awards | Source key, append-only ledger and projection trigger; this read-only report reconciles both coin and XP projections. | Review points rules and grants independently. |
| Legacy imports and adjustments | Import receipt/history identifies old records; validation should compare projection with append-only source rows. | No import, data repair or deletion in this PR. |
| Payments, donations, subscriptions, chargebacks | Separate money records and settlement audit trail; F-05 covers the consecutive-period reversal. | Full financial source reconciliation, currency, authorization and audit review remain open. |

The service-only `read_ledger_integrity` returns counts without member or space identifiers. It uses one snapshot and counts mismatches per member, including ledger-only rows and nonzero projections without ledger rows. A future approved staging-only nightly check can treat `ok: false` as an operational alert and pass counts to the approved AP-05/AP-06 path. No schedule or recipient is configured here. If a count is nonzero, reconcile source records before proposing changes; do not run a write fix automatically.
