# Production checklist (before the beta, 18 Jan 2027)

Production Supabase project: `hnrqxljywcecfucvtyrh`. Staging (`ymyijyrbcnudogecvacd`) is the reference: copy what it has.

Tick each item once it's done and checked, and add new items as tasks find them.

## Supabase Auth (from F-06; staging was set on 1 Dec)

- [ ] **Emails:** the "Magic link or OTP" and "Confirm sign up" templates both include `{{ .Token }}`, so the email carries the 6-digit code.
- [ ] **Email OTP length:** 6. The default was 8; the code screen has six boxes.
- [ ] **Email OTP expiry:** 600 s. The code screen says "It works for 10 minutes".
- [ ] **Google provider** enabled, with the client ID and secret. Done 30 Nov, per B-13.
- [ ] **Site URL** is `https://app.wemovetomorrow.com`. The redirect URLs include `https://app.wemovetomorrow.com/**`. Done 30 Nov for the site URL; recheck the redirect list once the custom domain is active.
- [ ] **Custom SMTP** (Resend, `no-reply@send.wemovetomorrow.com`). Done 30 Nov, per B-12. F-12 raises the send limit.

## Database

- [ ] **Migrations applied:** GitHub → Actions → Database migrations → Run workflow → `production`, from `main`. Until then, signing in on `wmt-v2.pages.dev` fails.
- [ ] **WMT owner:** after Muheez first signs in on production, make him owner of the WMT Space (F-10 seeds the Space without one).
- [ ] **Supabase Pro** for production before the switch (DEC-01). Not needed for the beta itself.

## Payments

- [ ] **Paystack:** compliance finished and live keys saved, per B-15. The live keys go only in the production Workers.
