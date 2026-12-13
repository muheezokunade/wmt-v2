# Deployment safety: staging preview gate and rollback decision

**Scope:** this first section covers PR previews only; the production release gate is the last section. Do not deploy to or roll back production by hand from these steps. A PR preview already exists before the smoke step can read it; failure stops the review-link update and downstream QA. It does not undo the Pages upload or make a production promotion.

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
2. **Verify before promotion:** build the previous app revision against the new schema on a disposable database; exercise critical read/write paths on synthetic fixtures. Author and Reviewer record both SHAs and evidence. That whole cross-version job is not wired by this preview-only slice.
3. **Hold on failure:** record the failed preview, keep the last known-good Pages artifact, and do not promote. Reviewer owns the staging selection; Muheez explicitly approves any production change.
4. **Rollback:** if the old app still passed against the expanded schema, select the previous known-good Pages build in an approved staging drill; keep the expanded schema active. If it is incompatible, do not run a destructive migration or restore over live data. Stop and review a forward-compatible fix or the separately approved recovery runbook. Record elapsed time and repeat public smoke.
5. **Contract later:** only after the rollback window and independent review remove obsolete schema pieces in a separate reviewed PR. A timed Pages rollback and old-build compatibility proof remain open here.

## Production release gate (F-13, deploy.yml on main)

**Production change: this gate runs only after Muheez approves the PR that adds it.** Each push to main then runs in this order:

1. **Note the live deployment.** `release-gate.mjs current` reads the deployment production serves now, so there's something to roll back to.
2. **Release candidate.** The same build goes to the Pages branch `release-candidate`, which isn't production, and `release-gate.mjs smoke` checks its immutable URL. **If the smoke fails, the job stops and production is not touched.**
3. **Production deploy.** Unchanged: `--branch=main`.
4. **Gate.** `release-gate.mjs guard` smokes the new production deployment and `https://wmt-v2.pages.dev`, retrying for about a minute while Pages moves the address over. If either fails, it rolls production back to step 1's deployment through the Pages API, times it, smokes again, writes the result to the job summary and fails the job.

The smoke is read-only: the app shell at `/` and `/today`, plus its JavaScript. It never signs in, submits a form, pays or messages anyone.

**After a rollback:** the database stays as it is. The old-app check (rules.md, "Database rollout") is what makes the previous build safe on the current schema. Fix forward in a new PR. If the summary says the smoke failed after the rollback too, the problem isn't the build (DNS, Pages or the database). Tell Muheez at once.

**Drill:** `.github/workflows/f13-rollback-drill.yml` runs all of this, including a timed rollback, on the throwaway Pages project `wmt-v2-rollback-drill`, never `wmt-v2`. It runs only on a push to the `f-13-rollback-drill` branch.
