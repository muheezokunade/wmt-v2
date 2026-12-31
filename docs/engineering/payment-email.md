# The email after a membership payment (PAYMENT-EMAIL)

Muheez, 31 December 2026: "When people start paying, let them receive the payment email." The look and the words are the ones in `docs/design/payment-email` (branch `reviewer-payment-email`).

## How it works

1. **The Worker** (`wmt-notify`, `workers/notify/src/paymentEmail.ts`) asks the database once a minute, after the notifications: which paid memberships have had no email?
2. **The database** (`claim_payment_emails`, update `20270222997595`) looks for payments made since the start time that have no row in `private.payment_emails`, gives each its row, and hands over 2 with everything the email says.
3. **The Worker** writes the email (`paymentEmailWords.ts`), gives it to Brevo and reports back (`report_payment_email`).

Nothing of it runs inside a payment: no trigger, and no payment function was changed. If all of this breaks, payments don't notice.

**Who gets one:** a first payment, a card renewal, a transfer, and one the owner marks paid. **Who doesn't:** a second checkout, a payment after cancelling, a card check, an early-exit charge, a refund or a chargeback, someone whose account is being deleted, and a payment moved from the old app.

**The dates and amounts** are worked out when the email goes, not when the payment row changes, from the same rows as Membership (`private.payment_email_facts`). `private.payment_email_last_day` is the same rule as `lastPaidAt` in `src/lib/membershipWords.ts`: change them together.

## Never twice

- One row for each payment, and the database allows only one.
- A claim takes a lock and marks the row `sending` before anything goes to Brevo. Two runs at once can't get the same one.
- **If Brevo doesn't answer** (or the Worker stops in the middle), the row becomes `unsure` and is never sent again: it may have arrived, and two emails look like two payments. Brevo also gets the row's id as an idempotency key.
- If Brevo **refuses** one, it's tried again after 5 minutes, 30 minutes, 2 hours and 12 hours, then no more (`failed`).
- If Brevo refuses **us** (the key, a blocked address, no emails left today), everything waits an hour. No try is used up.

## Settings

| Where | Name | What |
|---|---|---|
| GitHub environment secret | `BREVO_API_KEY` | A Brevo **API** key (not the SMTP key the sign-in codes use). No key, no email. |
| GitHub environment variable | `PAYMENT_EMAIL_SEND` | Production: on when empty, `false` turns it off (the go-live step fills it in). Staging: `true` to send, anything else is off. Off, the Worker doesn't even ask. |
| GitHub environment variable | `PAYMENT_EMAIL_FROM` | `info@wemovetomorrow.com`, also when empty on production. It must be on a domain Brevo has checked. Printed in public logs. |
| GitHub environment variable | `PAYMENT_EMAIL_REPLY_TO` | `info@wemovetomorrow.com`, also when empty on production: where replies go. Printed in public logs, so never a personal address. |
| GitHub environment variable | `PAYMENT_EMAIL_DAILY` | How many a day (100 if empty). The rest wait for the next day, oldest first. Brevo's 300 a day are shared with the sign-in codes. |
| Staging secret | `PAYMENT_EMAIL_ONLY` | The one address staging may email. Without it staging sends nothing. |
| Database flag | `payment_email` | The quick switch. |
| Database | `private.payment_email_state.send_from` | The start time: 31 December 2026, midnight in Lagos. |

In Brevo, **blocking of unknown IP addresses must be off for API keys** (Security, Authorised IPs): a Worker has no fixed address. If it's on, Brevo answers 401 and everything waits.

## Turning it on (production, only with Muheez's yes)

1. The database update `20270222997595` (it comes off).
2. The app's release, so `/email/payment-sky.jpg` and `/email/payment-logo.png` are on app.wemovetomorrow.com.
3. The secret. The variables above only if they should differ from what the step fills in.
4. Go live, step **notify**, with **send ticked** (unticked, it would stop everyone's notifications).
5. Go live, step **oneoff**: `payment-email-on.private.sql`. The step first checks that both pictures answer, as pictures, on our own address, and stops if they don't. It prints how many are due an email. Then `payment-email-check.private.sql` to see them go: 2 a minute.

## Turning it off

- **At once:** `payment-email-off.sql`. From the next minute nothing goes; at most 2 already handed over still do. Switched on again, it carries on from the same start time, and nobody gets a second one.
- **The update itself:** `2026-12-31-payment-email-undo.sql`. Read its header first.

## To look at the email

`npx --yes tsx@4.19.2 scripts/workers/payment-email-print.ts card html > card.html` (or `transfer`, `hand`, `free`, `longer`, `ending`; or `text`, `subject`). It sends nothing.
