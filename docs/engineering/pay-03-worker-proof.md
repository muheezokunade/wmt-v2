# PAY-03: staging Worker redelivery proof

The existing `replay_test_webhook` action only exercises the database boundary. It is not an end-to-end proof.

1. Use an active WMT test member with a `wmt-staging-…@example.test` account and a new synthetic Paystack **test mode** membership payment. Confirm Test mode and that the event's **currently configured** webhook destination is the deployed staging payments Worker, including its path. Stop if either is unclear. Do not change the webhook configuration or reuse a live event.
2. Capture the first delivery's provider event ID, destination, UTC time and HTTP result. Wait for the Worker to process it. Open **Staging tools**, dispatch from this PR's branch, select `webhook_worker_snapshot`, supply the member's exact first name and synthetic payment reference, untick Owner and Tasks, and leave Drop blank, Undo off, Renewal none. Save the run URL and its snapshot fingerprint. The job rejects missing, unpaid, unsigned, non-test or unprocessed fixtures.
3. Use [Paystack's Test mode redelivery control](https://support.paystack.com/en/articles/10609026) to resend **only that event** once. Wait for a new delivery entry to the same Worker with a successful response. Run the same read-only snapshot again and require the same fingerprint. Repeat one delivery and comparison at a time for **five** confirmed redeliveries. If the provider does not permit the resend or the result changes, stop and report the failure. Do not forge a webhook, disable validation, or mark a direct database replay as end-to-end.
4. Post on #27: the original plus five delivery results, each staging snapshot run link, the unchanged fingerprint, and the sanitized payment, invoice, webhook, subscription and audit rows. Do not attach raw payloads, card data, signatures, member details, or keys.

The snapshot makes no database writes and cannot be started against production through this workflow. If the dashboard is not accessible or staging Actions cannot be dispatched, this proof stays open.

### Initialize one hosted Test Mode checkout

For the approved follow-up to run #30, dispatch `paystack_test_payment` once on this PR's branch. Enter `Trialfix` and the exact synthetic reference printed by run #30. Set `confirmed_test_webhook_url` to the exact URL confirmed in Paystack's Test Mode dashboard. Untick Owner and Tasks, leave Drop blank, set Undo off and Renewal to none.

The job requires the staging project, a test key and the exact deployed staging Worker URL. It first checks the existing pending payment and verifies that Paystack explicitly reports the old reference absent. Only then does it reserve the same payment with a provider-compatible reference (hyphen instead of underscore) and initialize one hosted checkout. It does not create a new invoice or send card fields. The reference reservation prevents a second initialization, even if the response is lost. If any check fails, stop for inspection; do not retry or create another payment.

Share only the validated hosted checkout URL for this synthetic Test Mode session on the private #27. The owner completes it on Paystack using test details only. The return URL stays on the staging Worker and is deliberately not the app's verify-on-return route; the hosted page may return to a not-found response after success. Read the original delivery from Paystack and run the read-only snapshot with the **new** reference. Do not change Paystack webhook settings, use live keys, or handle real card data.
