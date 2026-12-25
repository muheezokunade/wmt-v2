# Production checklist (before the beta, 18 Jan 2027)

Production Supabase project: `hnrqxljywcecfucvtyrh`. Staging (`ymyijyrbcnudogecvacd`) is the reference: copy what it has.

Tick each item once it's done and checked, and add new items as tasks find them. **The order to do them in, with the workflow for each step: [runbooks/go-live.md](runbooks/go-live.md).**

## Supabase Auth (from F-06; staging was set on 1 Dec)

- [ ] **Code email, OTP and send limit (F-12):** run GitHub → Actions → Auth email settings → Run workflow → `production`, from `main`. It writes what `supabase/auth.json` and `supabase/templates/` hold:
  - the "Magic link or OTP" and "Confirm sign up" templates, both carrying `{{ .Token }}`
  - OTP length 6 (the code screen has six boxes)
  - OTP expiry 600 s ("It works for 10 minutes")
  - 250 emails an hour (BREVO; 100 while on Resend Free)

  The run re-reads the settings and fails if anything still differs.
- [ ] **Google provider** enabled, with the client ID and secret. Done 30 Nov, per B-13.
- [ ] **Site URL** is `https://app.wemovetomorrow.com`. The redirect URLs include `https://app.wemovetomorrow.com/**`. Done 30 Nov for the site URL; recheck the redirect list once the custom domain is active.
- [ ] **Custom SMTP** (Resend, `no-reply@send.wemovetomorrow.com`). Done 30 Nov, per B-12. F-12 raises the send limit.

## Database

- [ ] **Migrations applied:** GitHub → Actions → Database migrations → Run workflow → `production`, from `main`. Until then, signing in on `wmt-v2.pages.dev` fails.
- [ ] **WMT owner:** after Muheez first signs in on production, make him owner of the WMT Space (F-10 seeds the Space without one).
- [ ] **Supabase Pro** for production before the switch (DEC-01). Not needed for the beta itself.

## Files (R2, from F-07)

- [ ] **One bucket per environment:** staging uses `wmt-v2-files-staging` and production `wmt-v2-files`. Pull request code runs on the staging Worker, so staging keys must never reach production voice notes.
- [ ] **Production keys:** the `production` GitHub Environment has `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` for a token scoped to `wmt-v2-files` only. Staging's token is scoped to `wmt-v2-files-staging` only.
- [ ] **Remove the repository-level R2 secrets** once both Environments have their own. Otherwise they stand in for a missing Environment secret. The Workers deploy refuses keys that can read the other environment's bucket.
- [ ] **Production Worker** `wmt-files-production` passes its deploy health check. It allows only `app.wemovetomorrow.com` and `wmt-v2.pages.dev`, never previews.

## Payments

- [ ] **Paystack:** compliance finished and live keys saved, per B-15. The live keys go only in the production Workers.
