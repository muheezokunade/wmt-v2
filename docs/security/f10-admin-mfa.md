# F-10: admin two-step sign-in (#263)

Owners and admins of a Space pass a second sign-in step before admin pages and admin actions. The
second step is a 6-digit code from an authenticator app (TOTP): Google Authenticator, Microsoft
Authenticator, 1Password, Authy or any app that reads the QR code. Phone and SMS codes stay off.

## How it works

- **Database.** `private.has_role` treats an owner or admin as a member unless their token's `aal`
  claim is `aal2`. Every admin function and admin RLS policy goes through `has_role`, so one check
  covers them. The Paystack reconciliation policy checks roles directly and has the same check.
  Tokens with no `aal` claim (the service role, SQL tests) are unchanged. Real Auth tokens always
  carry it. Migration `20270221121000_f10_admin_mfa.sql`.
- **App.** The `/admin/*` pages sit behind `src/app/AdminMfaGate.tsx`. An owner or admin sets up the
  app once (QR code or key), then enters a code once per session. Members and moderators see no change.
- **Auth settings.** TOTP is on in `supabase/config.toml` (local) and `supabase/auth.json`, which
  `auth-config.yml` applies to staging on merge to main. Production is applied by hand.

## Known gap

`workers/payments/src/adminRefund.ts` calls `reserve_admin_refund` with the service role and passes
the admin's id, so the database can't see their `aal`. The Worker should refuse unless the token it
already verifies has `aal: "aal2"`. It's in the payments lane and is filed as a follow-up.

## Lost phone or new phone

1. Ask the admin to set up a backup authenticator when they enroll (a second phone or a password
   manager such as 1Password holds the same key), so a lost phone is not a lockout.
2. If they are locked out, someone with the project's service role removes the factor: Supabase
   dashboard, Authentication, Users, the person, then delete their MFA factor. Or with the Admin
   API: `DELETE /auth/v1/admin/users/{user_id}/factors/{factor_id}` with the service role key.
3. They sign in again with their email code and set up the app again on the admin pages.

Check who is asking before removing a factor: confirm by a channel you already use with that
person, not by a reply to the request itself. Removing a factor is the step an attacker would ask for.

## Tests

- `supabase/tests/database/f10_admin_mfa.test.sql`: 10 checks on a fresh local database.
- `scripts/security/mfa-api.mjs`: a synthetic owner on the local stack is refused at aal1, enrolls
  a real TOTP factor, passes it and is allowed at aal2.
- `src/app/adminMfaGate.test.tsx`: the admin gate.
- All run in `.github/workflows/f10-admin-mfa.yml`. No staging or production connection.
