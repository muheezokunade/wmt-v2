# Sign-in emails that move to Brevo by themselves (MAIL-FALLBACK)

**Built switched off, not deployed** (#27, Reviewer 23 Dec, asked for by Muheez). For January, after a test on staging and Muheez's yes. Until then Supabase sends the code emails by SMTP, as today. For 30 December, see `brevo-steps.md`.

## What it does

Supabase Auth's **Send Email hook**: instead of sending the code email by SMTP, Supabase calls our small Worker (`workers/mail`, named `wmt-mail`) with the person's address, the code and a signature. The Worker:

1. **Checks the signature** (Standard Webhooks: `webhook-id`, `webhook-timestamp`, `webhook-signature`, HMAC with the hook's secret). Anything unsigned, wrongly signed or more than 5 minutes old is refused, and nothing is sent.
2. **Fills in our two templates** (`supabase/templates`, copied into `src/templates.ts` by `make-templates.mjs`; a test fails if they drift). It sends only the two sign-in emails (`magiclink`/`email` and `signup`). Any other kind is refused, not sent.
3. **Sends with Resend.** The hook's `webhook-id` is Resend's `Idempotency-Key`, so asking Resend twice can't send twice.
4. **Sends with Brevo instead only when Resend certainly didn't send it:** its daily or monthly allowance is used up, it's busy (`rate_limit_exceeded`), or it refused (a 4xx).
5. **Tells Muheez once a day** (Sentry, which emails them) when Brevo first takes over, with counts only: "Brevo took over sign-in emails today (daily_quota_exceeded). So far today: 100 by Resend, 1 by Brevo, 0 not sent."

Supabase gives a hook 5 seconds in all, its own retries included. Everything above ends within 4.2 s: Resend 1.8 s, Resend again 1.2 s, Brevo with what's left.

## One request, one email

- **The ledger:** a small Durable Object (SQLite) keeps each request's `webhook-id` and what happened. The same request arriving again after its email went sends nothing. Two copies at the same moment send one.
- **The case nobody can know:** Resend gives no answer, or a server error. Then Resend is asked once more with the same key, which can't send a second email. **If it's still unclear, Brevo is not tried**, because the person may already have the code. Supabase is told it went. If it didn't, the person taps "send a new code" after the minute, which is a new request and can go through Brevo. The same holds if Brevo gives no answer: no third try.
- **Brevo never says "limit reached":** past its daily allowance it holds emails for later. So the ledger counts what Brevo took each UTC day, and stops at `BREVO_DAILY_LIMIT` (290 of Brevo Free's 300), so a code is never queued for tomorrow.
- **If the ledger can't be reached:** Resend only, whose key still stops a second email. Brevo is never tried without the count.

## When neither can send

The Worker answers `429` with `{"error":{"http_code":429,"message":"Email rate limit exceeded"}}` and no `retry-after`, so Supabase doesn't retry. Those are the words the app already turns into its "emails are used up for now, use Google" message (`src/lib/auth/session.ts`). **To check on staging:** that Supabase passes this message through to the app. Its documentation doesn't say. If it doesn't, the app needs one small change to recognise what Supabase sends instead.

## Nothing personal is written anywhere

No address or code in any log, error, Sentry message or ledger row. The ledger keeps an id from Supabase, a state, a day and counts, and deletes rows after two days. A service's error is kept as a fixed word (`daily_quota_exceeded`, `resend_500`), never its own text, which can quote the address. Tests check all of this.

## Secrets (never in the repo, a chat or #27)

Each goes into the Worker with `wrangler secret put <NAME> --config workers/mail/wrangler.toml --env staging` (or `production`). Whoever runs it pastes the value at the prompt.

| Secret | Where it comes from |
| --- | --- |
| `SEND_EMAIL_HOOK_SECRET` | Supabase → **Authentication** → **Hooks** → **Send Email** → the secret it generates (`v1,whsec_…`) |
| `RESEND_API_KEY` | Resend → **API Keys** → **Create API key**, sending access only |
| `BREVO_API_KEY` | Brevo → **Settings** → **SMTP & API** → **API keys** tab. An **API key**, not the SMTP key `brevo-steps.md` uses |

The variables in `wrangler.toml` aren't secret: the sender's name and address, `BREVO_ON` (Brevo may take over only when it's `"true"`; it ships `"false"`) and `BREVO_DAILY_LIMIT`.

## Switching it on (staging first; only with Muheez's yes)

There's no deploy workflow yet: adding one comes with the yes.
1. Brevo's domain is authenticated (`brevo-steps.md`, part B).
2. Deploy: `wrangler deploy --config workers/mail/wrangler.toml --env staging`. It creates the ledger on the first deploy.
3. Put the three secrets in (table above).
4. Supabase staging → **Authentication** → **Hooks** → **Send Email** → **HTTP** → URL `https://wmt-mail-staging.<account>.workers.dev/v1/send-email`. Generate the secret, put it in the Worker (step 3), then **Enable**.
5. **Test on staging:**
   - a code through Resend;
   - with `RESEND_API_KEY` set to a wrong value, a code through Brevo, then one alert in Sentry;
   - with Brevo's key wrong too, the app's "emails are used up" message;
   - Supabase's hourly email limit (`rate_limit_email_sent`) still counting. Its documentation doesn't say whether it applies with the hook.
6. Then `BREVO_ON = "true"`, and production the same way.

## Switching it off (one switch, a minute)

Supabase → **Authentication** → **Hooks** → **Send Email** → **Disable**. Supabase sends by SMTP again at once, as today. Custom SMTP stays set up all along, untouched. The Worker can stay deployed; nothing calls it.

## What it costs: nothing

- **Workers Free:** 100,000 requests a day for the account, each email one request.
- **Durable Objects:** SQLite-backed objects are on the Workers Free plan, with 100,000 requests a day. An email uses about three.
- **Resend Free:** 100 a day. **Brevo Free:** 300 a day.
- Brevo's free plan adds its "Sent with Brevo" mark to emails it sends.

## Tests

`npx vitest run workers/mail`, with stand-ins for both services and made-up keys and addresses. They cover:
- a bad signature;
- Resend refusing (used up, busy, a 4xx), with an error, slow, or not answering;
- both down;
- Brevo's own count;
- a repeated request and two at once;
- no ledger;
- the daily alert;
- nothing personal written;
- 200 codes in a minute: 100 by Resend, then 100 by Brevo, each exactly once.
