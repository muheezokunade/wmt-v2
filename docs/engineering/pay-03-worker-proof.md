# PAY-03: staging Worker redelivery proof

The existing `replay_test_webhook` action only exercises the database boundary. It is not an end-to-end proof.

1. Use an active WMT test member with a synthetic `@example.com` account (Paystack refuses `.test`) and a new synthetic Paystack **test mode** membership payment. Confirm Test mode and that the event's **currently configured** webhook destination is the deployed staging payments Worker, including its path. Stop if either is unclear. Do not change the webhook configuration or reuse a live event.
2. Capture the first delivery's provider event ID, destination, UTC time and HTTP result. Wait for the Worker to process it. Open **Staging tools**, dispatch from this PR's branch, select `webhook_worker_snapshot`, supply the member's exact first name and synthetic payment reference, untick Owner and Tasks, and leave Drop blank, Undo off, Renewal none. Save the run URL and its snapshot fingerprint. The job rejects missing, unpaid, unsigned, non-test or unprocessed fixtures.
3. Use [Paystack's Test mode redelivery control](https://support.paystack.com/en/articles/10609026) to resend **only that event** once. Wait for a new delivery entry to the same Worker with a successful response. Run the same read-only snapshot again and require the same fingerprint. Repeat one delivery and comparison at a time for **five** confirmed redeliveries. If the provider does not permit the resend or the result changes, stop and report the failure. Do not forge a webhook, disable validation, or mark a direct database replay as end-to-end.
4. Post on #27: the original plus five delivery results, each staging snapshot run link, the unchanged fingerprint, and the sanitized payment, invoice, webhook, subscription and audit rows. Do not attach raw payloads, card data, signatures, member details, or keys.

The snapshot makes no database writes and cannot be started against production through this workflow. If the dashboard is not accessible or staging Actions cannot be dispatched, this proof stays open.

### Initialize one hosted Test Mode checkout

For the approved follow-up to run #30, dispatch `paystack_test_payment` once on this PR's branch. Enter `Trialfix` and the exact synthetic reference printed by run #30. Set `confirmed_test_webhook_url` to the exact URL confirmed in Paystack's Test Mode dashboard. Untick Owner and Tasks, leave Drop blank, set Undo off and Renewal to none.

The job requires the staging project, a test key and the exact deployed staging Worker URL. It first checks the existing pending payment and verifies that Paystack explicitly reports the old reference absent. Only then does it reserve the same payment with a provider-compatible reference (hyphen instead of underscore) and initialize one hosted checkout. It does not create a new invoice or send card fields. The reservation marker prevents a second initialization, even if the response is lost. If any check fails, stop for inspection; do not retry or create another payment.

Supply the recipient's RSA public key as base64 SPKI. The job emits only the encrypted URL; decrypt it off-runner and share the validated hosted URL privately with the owner. Post the non-sensitive test status on public #27. The owner completes it on Paystack using test details only. The return URL stays on the staging Worker and is deliberately not the app's verify-on-return route; the hosted page may return to a not-found response after success. Read the original delivery from Paystack and run the read-only snapshot with the same reference. Do not change Paystack webhook settings, use live keys, or handle real card data.

## Result, 15 Dec 2026 (Reviewer)

Passed on staging, end to end through Paystack Test mode and the deployed staging Worker, with no forged webhook.

- Hosted Test Mode checkout for a synthetic reference (`wmt_aec2c12d…`), initialized by [run 49579445046](https://github.com/muheezokunade/wmt-v2/actions/runs/49579445046) and completed by Muheez on Paystack's page (NGN 5,000, test).
- First delivery: `charge.success` to `https://wmt-payments-staging.muheezadedejiokunade.workers.dev/v1/paystack/webhook`, HTTP 200 on attempt 1. `payment.succeeded` audited at 15:44:49 UTC.
- Snapshot after the first delivery ([run 49580059862](https://github.com/muheezokunade/wmt-v2/actions/runs/49580059862)): fingerprint `a5d39e492dc4ad7cac6beee021c995a9`.
- Five resends of the same event from the Test Mode dashboard. Snapshots after resend 1 ([run 49581465438](https://github.com/muheezokunade/wmt-v2/actions/runs/49581465438)) and after resend 5 ([run 49582953084](https://github.com/muheezokunade/wmt-v2/actions/runs/49582953084)) show the same fingerprint: one `payment.succeeded`, no second invoice, period or audit row.
- Gap: snapshots after resends 1 and 5, not after each. The fingerprint covers payment, invoice, subscription, webhook and audit rows, so any change in between would still show at the end.
- The checkout's return URL (`/v1/paystack/test-checkout-return`) answers `not_found` on purpose (see above); the payment is unaffected.
