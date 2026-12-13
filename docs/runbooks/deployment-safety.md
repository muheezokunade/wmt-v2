# Deployment safety: staging preview gate and rollback decision

**Scope:** current PRs only. Do not deploy to or roll back production from this workflow. A PR preview already exists before the smoke step can read it; failure stops the review-link update and downstream QA. It does not undo the Pages upload or make a production promotion.

## Read-only staging smoke

After the preview upload, the gate accepts only the immutable HTTPS deployment subdomain of the WMT Pages project. It refuses production aliases and redirects. It verifies the root app shell, the /today route shell and a same-origin JavaScript bundle, each with a timeout. It does not sign in, submit forms, pay or message anyone. The synthetic CI cases cover healthy, wrong-origin, redirect, server-error and wrong asset response. Check the smoke step before treating a preview link as eligible for review.

## Independent staging capability switches

Set the staging environment variable `STAGING_DISABLED_CAPABILITIES` only after review; it defaults to no overrides and does not alter main's production rules.

| Switch value | Staging effect |
|---|---|
| `files` | Suppress the uploads/Files Worker URL |
| `payments` | Suppress payment initiation URL; no real payment work |
| `reader` | Suppress the dedicated Reader Worker URL |
| `registration` | Suppress registration Worker URL |

Comma-separated names compose; unknown names fail the staging build. This is build-time capability routing, not a durable user-cohort flag or an entitlement override. Never mix staging flags with live credentials.

## Expand, deploy, verify, contract

1. **Expand:** additive and compatible migration first; keep old RPC names/contracts and both reads valid through the rollback window. Backfill separately, idempotently, with a reviewed dry run.
2. **Verify before promotion:** build the previous app revision against the new schema on a disposable database; exercise critical read/write paths on synthetic fixtures. Author and Reviewer record both SHAs and evidence. Wired since F-13 part 2: `.github/workflows/f13-old-app-compat.yml` holds main's app (every RPC, argument, table and column it uses) against the PR's schema on a local database, on every PR that touches a migration. A break fails the PR unless it is listed in `docs/engineering/contract-steps.json` (see rules.md, "Database rollout").
3. **Hold on failure:** record the failed preview, keep the last known-good Pages artifact, and do not promote. Reviewer owns the staging selection; Muheez explicitly approves any production change.
4. **Rollback:** if the old app still passed against the expanded schema, select the previous known-good Pages build in an approved staging drill; keep the expanded schema active. If it is incompatible, do not run a destructive migration or restore over live data. Stop and review a forward-compatible fix or the separately approved recovery runbook. Record elapsed time and repeat public smoke.
5. **Contract later:** only after the rollback window and independent review remove obsolete schema pieces in a separate reviewed PR. A timed Pages rollback and old-build compatibility proof remain open here.

## Pausing a capability without a deploy (F-13 feature flags)

`LIVE_WORKERS` decides which production Workers a build talks to, and it changes only with a new production build. To stop a risky capability at once, use the database switches instead. The database enforces them, so no app build or Worker can go round them.

| Key | What it pauses | What members see |
|---|---|---|
| `payments_checkout` | A member starting a checkout or a card update (no Paystack checkout opens). Renewals on a saved card and payments an admin records by hand carry on. | "Payments are paused for a little while. Nothing was charged." |
| `file_uploads` | New uploads (voice notes, reflections, proofs). Existing files still play. | "Uploads are paused for a little while. Your recording is still here." |

- **One Space:** that Space's owner (signed in with a second factor) calls `set_feature_flag(space, key, enabled, reason)`. It writes a `feature_flag.set` row to `audit_log`. The Space's own switch wins over the all-Spaces one.
- **Every Space:** the service role only, with Muheez's approval for production. For example: `insert into public.platform_flags (key, enabled, reason) values ('payments_checkout', false, 'Paystack incident') on conflict (key) do update set enabled = excluded.enabled, reason = excluded.reason, updated_at = now();`. To turn it back on, set `enabled = true` or delete the row. A missing row means on.
- **Adding a key:** add it to both tables' `check (key in (...))` in a new migration, enforce it in the database (a trigger or the function that starts the work), map `feature_paused` in the Worker and the app, and add a row to this table.
