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
