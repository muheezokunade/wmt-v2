# CI private mode (CI-PRIVATE)

**Status: ready, switched off.** Muheez plans to make `muheezokunade/wmt-v2` private from mid-January, once building slows.
GitHub Actions is free on a public repository. On a private one, each plan includes a monthly allowance (Free 2,000
minutes, Pro 3,000), and GitHub rounds **each job** up to a whole minute. This page covers what private mode changes,
what it costs, what going private loses, and the switch-day checklist.

- **One switch:** the repository variable **`CI_MODE`**. Set it to `private` to turn private mode on. Delete it, or set any
  other value, to go back to public mode, which is exactly today's CI.
- **No gate is dropped.** Every money, payments, migrations, RLS, races, F-19 security, auth, backups-restore and
  go-live check runs on pull requests in both modes, on the same files as today.
- **Tested:** `scripts/ci/ci-private.test.mjs` runs in `npm test`. It evaluates every `CI_MODE` condition in both modes (see
  "How it's tested").

Numbers come from the CI-TRIM measurements on #27 (18 Dec): Codex's 7-day table, and every job run on 18 Dec after
the five CI-TRIM cuts (#535, #536, #537, #539, #542). The scripts are in the CI-TRIM thread. Prices are GitHub's
(standard Linux runner, $0.006 a minute past the allowance).

## What private mode changes

| | Public mode (today) | Private mode |
|---|---|---|
| **Browser tests on a PR** (`e2e-local.yml`) | 390, 820, 1440 and iPhone, plus the Plain/Dawn/Dusk screens: **20.5 min a run** | **390 px only**, with B-17, UI-MOTION, the files Worker and every test member as today: **about 7.8 min a run** |
| **The full browser matrix** | on every PR push | on **every merge to `main`** (a newer merge cancels an older run still going) |
| **TH-01 states and browsers** (`th01-states.yml`, 7 jobs, about 57 min) | on a PR that changes the looks files | on the **merge to `main`** that changes the same files |
| **F-01 launch rehearsal** (`f01-local.yml`, 1,000 synthetic members) | on a PR that changes `scripts/load/**` | on the **merge to `main`** that changes the same files (and by hand) |
| **Superseded runs** | every push runs to the end | a new push to a PR **cancels its older run** in 11 local-only workflows (no environment, no secrets, and no before-the-fix proof job, since editing one of those re-runs a proof that now fails) |
| `ci.yml`, the Database gate (`race-tests.yml`), secret scan, the PR preview deploy | every push | **unchanged** |
| Every path-filtered gate (63 of them start their own Supabase) | when its files change | **unchanged** |
| Scheduled jobs (backups 3× a day, retention, uptime, job health, accounts...) | as scheduled | **unchanged** |

The visual checks that move to `main` aren't gates: they compare screens. If one fails after a merge, the fix is the
next PR, as with any failed main check today.

## Projected minutes a month

From 18 Dec's numbers: 2.8 pushes a PR (re-runs included) and 0.89 merges a PR. Scheduled jobs come to about 767 a
month. Manual staging runs are counted at **a quarter** of the launch weeks' 1,569, since staging proofs and drills slow
down after launch.

| | PRs | merges | scheduled | manual | **total** | Free (2,000) | Pro (3,000) |
|---|---:|---:|---:|---:|---:|---:|---:|
| **5 changes a week, public mode** | 2,821 | 191 | 767 | 392 | **4,171** | +2,171 ($13) | +1,171 ($7) |
| **5 changes a week, private mode** | 1,870 | 642 | 767 | 392 | **3,671** | +1,671 ($10) | +671 ($4) |
| 5 a day, public mode | 19,747 | 1,335 | 767 | 392 | 22,241 | +20,241 ($121) | |
| 5 a day, private mode | 13,090 | 4,492 | 767 | 392 | 18,741 | +16,741 ($100) | |

The cancelling of superseded runs isn't in these figures, since it can only be measured once it's on. 10% of PR minutes
would be about 190 a month at 5 a week.

**2,000 a month isn't reachable at 5 changes a week without running gates less often.** After the browser cut, what's
left on a PR is mostly gates:
- **About 40 min a PR** goes to the path-filtered gates. In the build-out week they ran 6.8 times a PR, because nearly
  every PR touched migrations.
- The rest: the Database gate 10, `ci` 8, and secret scan and preview deploy about 6 each.

**The next lever (B, after the beta):** one "database gates" job a push that starts Supabase once and runs each gate
whose files changed. That saves about 8 to 12 minutes a PR, or 200 to 260 a month at 5 a week, and every gate's own
test must still fail when broken. With it and the cancelling, private mode comes to about **3,200 a month**. That fits
**Pro's 3,000** as soon as the path-filtered gates run a little less often than in the build-out week.

## Going private: what changes on GitHub

From GitHub's docs, checked 18 Dec 2026. Go by them if they've changed since.

| Feature | Public (today) | Private on **Free** | Private on **Pro** ($4 a month) | Free replacement we already have |
|---|---|---|---|---|
| Actions minutes | free | 2,000 included | 3,000 included | private mode (this page) |
| **Environments** (`staging`, `production`) and **environment secrets** | yes | **No.** After the switch, protection rules and environment secrets are ignored, and environments can't be configured. | yes | none: move every environment secret to repository level first |
| **Required reviewers / wait timer** on an environment | yes | no | **no** (public only on Free, Pro and Team) | a "started by Muheez" check at the start of each production job (below) |
| Deployment branch rules (e.g. production only from `main`) | yes | no | yes | partly: `deploy.yml` deploys production only on a push to `main`, and go-live, backups, retention, a06, move-me and AUD2-10 check `github.ref`. **`workers.yml` run by hand from any branch targets production**, so the environment is its only guard. |
| Branch protection and rulesets | yes | no | yes | none needed today: `main` has no protection rule or ruleset |
| Secret scanning and push protection | yes | no (needs Secret Protection on Team or Enterprise) | no | `secret-scan.yml` (gitleaks) on every push, and the GitGuardian check |
| Code scanning (CodeQL) | yes | no | no | none today; not used by this repo's workflows |
| Dependabot alerts and security updates | yes | yes | yes | |

**49 jobs use an environment:** 37 `staging`, the production deploys, backups, go-live and the AUD2-10 readiness check.
- **On Pro** they keep working as they are. Add a "main only" deployment branch rule to `production`, which covers
  `workers.yml` run by hand.
- **On Free** environments go away. **Staging and production use the same secret names with different values**
  (`workers.yml`: "staging keys must never be able to read production voice notes"), so they can't simply move to
  repository level. Every such secret would need a `_STAGING` or `_PRODUCTION` name and every workflow changed to
  match. That's a large change to the deploy paths, and the separation would rest on workflow code instead of GitHub.
- **Neither plan keeps "Muheez approves each production run."**

**Recommendation: Pro.** It's Muheez's choice; see his question on #27 (18 Dec, 16:27).

## Secrets and variables on private Free (CI-PRIVATE, Reviewer 18 Dec 5:05pm)

Muheez chose **private on GitHub Free** (#27, 18 Dec). Free has no environments on a private repo, so in private mode:
- **Every job that has `environment: staging/production` today runs without one** (`environment` evaluates to empty) and
  reads its target's **repository** secrets and variables, named **`STAGING_<name>`** or **`PRODUCTION_<name>`**. There's
  no fallback to the bare name, so a missing one fails the job instead of quietly using the other target's value.
- **Public mode reads the same names as today**, from the environments.
- **Not renamed:** repository-wide switches (`LOOKS_OFF`, `MOTION_ON`, `CSP_MODE`, `GOOGLE_BUTTON_ON`, `GOOGLE_WEB_CLIENT_ID`,
  `NOTIFY_SEND`, `ACCOUNT_DELETION`, `RETENTION_*`, `BACKUPS_PRODUCTION_ENABLED`, `A06_PRODUCTION_PLAN`, `LIVE_WORKERS`,
  `QF_CONTENT_SCOPE`, `STAGING_*`) and names that already say their target (`QF_PRODUCTION_CLIENT_ID`,
  `QF_PRODUCTION_CLIENT_SECRET`), which stay at repository level under their own names.
- **The production guard:** every job that can reach production starts with "Private mode: production only from main,
  started by muheezokunade". In private mode it fails the job unless `github.ref` is `refs/heads/main` and
  `github.triggering_actor` is `muheezokunade`. That covers `workers.yml` run by hand from a branch. A scheduled run (the
  production backups) counts as whoever last changed its schedule, so a schedule change has to come from Muheez's account,
  as every merge does today.
- **Left exactly as they are:** the before-the-fix proof workflows (`reader-speed.yml`, `staging-cron.yml` and the F18 and
  A01 races). Editing one re-runs a proof that now fails. `reader-speed.yml` and `staging-cron.yml` use the `staging`
  environment, so on private Free they need `staging`'s names at repository level under the **bare** name, or they wait
  until the repo is public again. They're staging-only measurements, not gates.

**The names to create** (Settings → Secrets and variables → Actions, Repository). Values come from the matching
environment, and never go in a chat or a file:

| Kind | Name in the `staging`/`production` environment today | Repository name for staging | Repository name for production |
|---|---|---|---|
| secret | `BACKUP_AGE_IDENTITY` | `STAGING_BACKUP_AGE_IDENTITY` | `PRODUCTION_BACKUP_AGE_IDENTITY` |
| secret | `CLOUDFLARE_ACCOUNT_ID` | `STAGING_CLOUDFLARE_ACCOUNT_ID` | `PRODUCTION_CLOUDFLARE_ACCOUNT_ID` |
| secret | `CLOUDFLARE_API_TOKEN` | `STAGING_CLOUDFLARE_API_TOKEN` | `PRODUCTION_CLOUDFLARE_API_TOKEN` |
| secret | `OLD_APP_DB_URL` | `STAGING_OLD_APP_DB_URL` | `PRODUCTION_OLD_APP_DB_URL` |
| secret | `PAYSTACK_SECRET_KEY` | `STAGING_PAYSTACK_SECRET_KEY` | `PRODUCTION_PAYSTACK_SECRET_KEY` |
| secret | `PAYSTACK_WEBHOOK_SECRET` | `STAGING_PAYSTACK_WEBHOOK_SECRET` | `PRODUCTION_PAYSTACK_WEBHOOK_SECRET` |
| secret | `QF_CLIENT_ID` | `STAGING_QF_CLIENT_ID` | - |
| secret | `QF_CLIENT_SECRET` | `STAGING_QF_CLIENT_SECRET` | - |
| secret | `R2_ACCESS_KEY_ID` | `STAGING_R2_ACCESS_KEY_ID` | `PRODUCTION_R2_ACCESS_KEY_ID` |
| secret | `R2_BACKUPS_ACCESS_KEY_ID` | `STAGING_R2_BACKUPS_ACCESS_KEY_ID` | `PRODUCTION_R2_BACKUPS_ACCESS_KEY_ID` |
| secret | `R2_BACKUPS_SECRET_ACCESS_KEY` | `STAGING_R2_BACKUPS_SECRET_ACCESS_KEY` | `PRODUCTION_R2_BACKUPS_SECRET_ACCESS_KEY` |
| secret | `R2_SECRET_ACCESS_KEY` | `STAGING_R2_SECRET_ACCESS_KEY` | `PRODUCTION_R2_SECRET_ACCESS_KEY` |
| secret | `SUPABASE_ACCESS_TOKEN` | `STAGING_SUPABASE_ACCESS_TOKEN` | `PRODUCTION_SUPABASE_ACCESS_TOKEN` |
| secret | `SUPABASE_DB_PASSWORD` | `STAGING_SUPABASE_DB_PASSWORD` | `PRODUCTION_SUPABASE_DB_PASSWORD` |
| secret | `VAPID_PRIVATE_KEY` | `STAGING_VAPID_PRIVATE_KEY` | `PRODUCTION_VAPID_PRIVATE_KEY` |
| variable | `BACKUP_AGE_RECIPIENT` | `STAGING_BACKUP_AGE_RECIPIENT` | `PRODUCTION_BACKUP_AGE_RECIPIENT` |
| variable | `CLOUDFLARE_ACCOUNT_ID` | `STAGING_CLOUDFLARE_ACCOUNT_ID` | `PRODUCTION_CLOUDFLARE_ACCOUNT_ID` |
| variable | `SENTRY_DSN` | `STAGING_SENTRY_DSN` | `PRODUCTION_SENTRY_DSN` |
| variable | `SUPABASE_PROJECT_REF` | `STAGING_SUPABASE_PROJECT_REF` | `PRODUCTION_SUPABASE_PROJECT_REF` |
| variable | `VAPID_PUBLIC_KEY` | `STAGING_VAPID_PUBLIC_KEY` | `PRODUCTION_VAPID_PUBLIC_KEY` |
| variable | `VITE_PAYSTACK_PUBLIC_KEY` | `STAGING_VITE_PAYSTACK_PUBLIC_KEY` | `PRODUCTION_VITE_PAYSTACK_PUBLIC_KEY` |
| variable | `VITE_QURAN_READER_URL` | `STAGING_VITE_QURAN_READER_URL` | `PRODUCTION_VITE_QURAN_READER_URL` |
| variable | `VITE_SENTRY_DSN` | `STAGING_VITE_SENTRY_DSN` | `PRODUCTION_VITE_SENTRY_DSN` |
| variable | `VITE_TURNSTILE_SITE_KEY` | `STAGING_VITE_TURNSTILE_SITE_KEY` | `PRODUCTION_VITE_TURNSTILE_SITE_KEY` |
| variable | `VITE_WEBSITE_REGISTRATION_URL` | `STAGING_VITE_WEBSITE_REGISTRATION_URL` | `PRODUCTION_VITE_WEBSITE_REGISTRATION_URL` |
| variable | `VITE_WMT_2027_WHATSAPP_GROUP` | `STAGING_VITE_WMT_2027_WHATSAPP_GROUP` | `PRODUCTION_VITE_WMT_2027_WHATSAPP_GROUP` |


## Switch-day checklist (Muheez)

Before:
1. **Choose Free or Pro.** On Pro, upgrade first.
2. **On Pro:** in Settings → Environments → `production`, set **Deployment branches and tags → Selected: `main`**.
   **On Free:** don't switch until the secrets-by-name PR described above has merged. Same-named staging and production
   secrets can't both live at repository level.
3. **Pick a quiet day** with no PR waiting and no deploy running, and no go-live or drill planned.

The switch:
4. Settings → General → Danger Zone → **Change visibility → Private**.
5. Settings → Secrets and variables → Actions → **Variables → New repository variable: `CI_MODE` = `private`.**

Check it (the same day):
6. **A small PR** (a docs typo fix): its checks show the 390 px end-to-end job, with no 820 or 1440 results, plus `ci`,
   the Database gate and secret scan. Push twice and the first run shows **cancelled**.
7. **Merge it:** `deploy.yml` deploys staging, and Cloudflare and Supabase both show the new version. The full end-to-end
   matrix runs on `main`.
8. **Production deploy** (on the next real release): `deploy.yml`'s production job finishes, and so do the Workers'
   deploys. If one fails with a missing secret, stop and post on #27: an environment secret didn't carry over.
9. **Backups:** the next scheduled `backups.yml` run (08:30, 14:30 or 20:30 UTC) is green.
10. **A week later:** Settings → Billing → Actions usage. Compare it with the table above, and tell the Reviewer.

Switching back: delete the `CI_MODE` variable. Visibility is separate: making the repo public again restores free
minutes and the public-only features.

### The "started by Muheez" guard (if the approval matters)

Required reviewers can't be kept on a private repo short of Enterprise. A production job can instead start with:
`if: github.actor == 'muheezokunade' && github.triggering_actor == 'muheezokunade'`. That's not built yet, because it
changes the go-live workflows. It's a small PR once Muheez decides.

## How it's tested

`scripts/ci/ci-private.test.mjs` (in `npm test`, so in `ci.yml` on every push) reads every workflow and evaluates each `CI_MODE` condition
with a small evaluator for GitHub's expression language. It checks that:
- `CI_MODE` is only ever compared with `private`;
- in **public mode** every pull request job still runs, nothing is cancelled or queued, and the new `main` runs are
  skipped;
- in **private mode** only `th01-states.yml` and `f01-local.yml` are skipped on a PR, and both then run on `main` on
  the same files;
- no other workflow is skipped or cut down on a PR, and a gate workflow reads `CI_MODE` only in its concurrency block;
- `e2e-local.yml` runs 390 only on a private PR and the full matrix everywhere else;
- this page lists every workflow.

It fails on `main` before CI-PRIVATE.

## Every workflow

Generated from `.github/workflows` on 18 Dec. The test fails if a workflow is missing from this list.

| Workflow | On a pull request | Also runs | Private mode (`CI_MODE=private`) |
|---|---|---|---|
| `a01-day-close-sync.yml` | when its files change | - | unchanged |
| `a02-family-space.yml` | when its files change | push to a-02-*, by hand | unchanged |
| `a03-cron-count.yml` | when its files change | push to a-03-*, by hand | unchanged |
| `a03-notification-claim.yml` | when its files change | - | unchanged |
| `a05-one-checkout.yml` | when its files change | - | unchanged |
| `a06-usage.yml` | when its files change | schedule, by hand | unchanged |
| `a07-eight-digit-codes.yml` | when its files change | push to a-07-eight-digit-codes*, by hand | unchanged |
| `a07-gender-lock.yml` | when its files change | push to a-07-gender-*, by hand | unchanged |
| `a07-member-roles.yml` | when its files change | push to a-07-*, by hand | unchanged |
| `accounts.yml` | when its files change | schedule, by hand | unchanged |
| `alert-drill.yml` | never | by hand | unchanged |
| `ap01-readiness.yml` | when its files change | push to ap-01-readiness*, by hand | unchanged |
| `ap06-regression.yml` | when its files change | push to main | unchanged |
| `ap06-report.yml` | never | workflow_run | unchanged |
| `ap08-claim-sizes.yml` | when its files change | push to ap-08-claim-*, by hand | unchanged |
| `ap08-pending-claim.yml` | when its files change | push to ap-08-pending-*, by hand | unchanged |
| `ap08-producers.yml` | when its files change | - | unchanged |
| `auth-config.yml` | when its files change | push to main, schedule, by hand | unchanged |
| `backups.yml` | when its files change | schedule, by hand | unchanged |
| `ci.yml` | every push | push to main | unchanged |
| `d08-test-push.yml` | when its files change | by hand | unchanged |
| `d21-slept-off-race.yml` | when its files change | - | unchanged, and a new push cancels the PR's older run |
| `dependency-audit.yml` | never | push to f-19-dependency-*, schedule, by hand | unchanged |
| `deploy.yml` | every push | push to main | unchanged |
| `e2e-local.yml` | every push | push to main, by hand | 390 px smoke on the PR (no Plain/Dawn/Dusk screens); full matrix on every merge to `main` |
| `f01-local.yml` | when its files change | push to main, by hand | not on the PR; runs on the merge to `main` when the same files change |
| `f03-day-close.yml` | when its files change | push to f03-batched-day-close | unchanged |
| `f04-coin-guard.yml` | when its files change | - | unchanged |
| `f05-reversal.yml` | when its files change | - | unchanged, and a new push cancels the PR's older run |
| `f06-signin-email.yml` | when its files change | push to f-06-*, by hand | unchanged |
| `f07-first-run-grace.yml` | when its files change | push to f-07-not-due-yet*, by hand | unchanged |
| `f07-heartbeat.yml` | when its files change | - | unchanged, and a new push cancels the PR's older run |
| `f07-job-health.yml` | when its files change | push to f-07-health-*, by hand | unchanged |
| `f09-provider-reconciliation.yml` | when its files change | - | unchanged |
| `f09-reconciliation-ui.yml` | when its files change | - | unchanged |
| `f10-admin-mfa.yml` | when its files change | push to f-10-*, by hand | unchanged |
| `f10-refund-aal2.yml` | when its files change | push to f-10-refund-*, by hand | unchanged |
| `f11-abuse.yml` | when its files change | push to f-11-abuse-*, by hand | unchanged |
| `f11-export-limit.yml` | when its files change | push to f-11-export-*, by hand | unchanged |
| `f11-rate-limits.yml` | when its files change | push to f-11-*, by hand | unchanged |
| `f11-sign-in-limits.yml` | when its files change | push to f-11-sign-in-*, by hand | unchanged |
| `f11-turnstile.yml` | when its files change | by hand | unchanged |
| `f11-verify-limit.yml` | when its files change | push to f-11-verify-*, by hand | unchanged |
| `f12-wmt-assumptions.yml` | when its files change | push to f-12-*, by hand | unchanged |
| `f13-deploy-queue.yml` | when its files change | push to f-13-deploy-queue* | unchanged |
| `f13-feature-flags.yml` | when its files change | push to f-13-feature-*, by hand | unchanged |
| `f13-migrations-queue.yml` | when its files change | - | unchanged |
| `f13-old-app-compat.yml` | when its files change | push to f-13-compat-*, f-13-old-app-*, by hand | unchanged |
| `f13-release-gate.yml` | when its files change | push to f-13-release-* | unchanged |
| `f13-rollback-drill.yml` | never | push to f-13-rollback-drill | unchanged |
| `f13-smoke-regression.yml` | when its files change | - | unchanged, and a new push cancels the PR's older run |
| `f15-budget.yml` | when its files change | - | unchanged, and a new push cancels the PR's older run |
| `f17-local-resilience.yml` | when its files change | - | unchanged, and a new push cancels the PR's older run |
| `f17-success-after-reversal.yml` | when its files change | - | unchanged |
| `f18-01-buddy-lock.yml` | when its files change | - | unchanged |
| `f18-03-miss-item-lock.yml` | when its files change | - | unchanged |
| `f18-05-leave-lock.yml` | when its files change | - | unchanged |
| `f18-08-10-regressions.yml` | when its files change | by hand | unchanged |
| `f18-11-cancel-race.yml` | when its files change | - | unchanged |
| `f18-12-duplicate-checkout.yml` | when its files change | - | unchanged |
| `f18-ledger-integrity.yml` | when its files change | - | unchanged, and a new push cancels the PR's older run |
| `f19-anon-execute.yml` | when its files change | - | unchanged, and a new push cancels the PR's older run |
| `f19-api-access.yml` | when its files change | push to f-19-api-*, f-20-api-*, by hand | unchanged |
| `f19-file-content.yml` | when its files change | push to f-19-file-*, by hand | unchanged |
| `f19-findings.yml` | when its files change | push to f-19-*, by hand | unchanged |
| `f19-key-rotation-drill.yml` | never | push to f-19-key-rotation-drill, by hand | unchanged |
| `f19-r1-invite-role.yml` | when its files change | - | unchanged |
| `f19-r2-removed-members.yml` | when its files change | - | unchanged |
| `f19-r4-gender-space.yml` | when its files change | - | unchanged |
| `f19-r5-platform-pause.yml` | when its files change | - | unchanged |
| `f19-r6-exit-grants.yml` | when its files change | - | unchanged |
| `f19-review.yml` | when its files change | push to f-19-review-* | unchanged, and a new push cancels the PR's older run |
| `f19-safe-path.yml` | when its files change | push to f-19-safe-path, by hand | unchanged |
| `f19-session.yml` | when its files change | push to f-19-session-*, by hand | unchanged |
| `f20-notifications.yml` | when its files change | push to f-20-notifications, by hand | unchanged |
| `f20-quiet-hours.yml` | when its files change | push to f-20-quiet-hours, by hand | unchanged |
| `f20-reminder-currency.yml` | when its files change | push to f-20-reminder-currency, by hand | unchanged |
| `f20-space-plan.yml` | when its files change | push to f-20-space-plan, by hand | unchanged |
| `f20-three-spaces.yml` | when its files change | push to f-20-*, by hand | unchanged |
| `f21-incident-plan.yml` | when its files change | push to f-21-incident-* | unchanged, and a new push cancels the PR's older run |
| `g03-rapid-taps.yml` | when its files change | by hand | unchanged |
| `go-live.yml` | never | by hand | unchanged |
| `job-health.yml` | never | schedule, by hand | unchanged |
| `mg02-compare.yml` | when its files change | by hand | unchanged |
| `migration-dry-run.yml` | never | schedule, by hand | unchanged |
| `migrations.yml` | when its files change | push to main, by hand | unchanged |
| `move-me.yml` | never | by hand | unchanged |
| `nightly-checks.yml` | when its files change | schedule, by hand | unchanged |
| `production-readiness.yml` | never | by hand | unchanged |
| `quran-worker.yml` | when its files change | push to main | unchanged |
| `race-tests.yml` | every push | push to main, by hand | unchanged, and a new push cancels the PR's older run |
| `reader-speed.yml` | when its files change | by hand | unchanged |
| `readiness.yml` | never | schedule, by hand, issues, workflow_run | unchanged |
| `registration-worker.yml` | when its files change | push to main, by hand | unchanged |
| `regression-walk.yml` | never | by hand | unchanged |
| `retention.yml` | when its files change | schedule, by hand | unchanged |
| `secret-scan.yml` | every push | push to main, f-19-secret-*, by hand | unchanged |
| `staging-auth-triage.yml` | when its files change | by hand | unchanged |
| `staging-checks.yml` | when its files change | by hand | unchanged |
| `staging-cleanup.yml` | when its files change | schedule, by hand | unchanged |
| `staging-cron.yml` | when its files change | push to main, by hand | unchanged |
| `staging-fixtures.yml` | when its files change | by hand | unchanged |
| `staging-jobs.yml` | when its files change | by hand | unchanged |
| `staging-proofs.yml` | when its files change | by hand | unchanged |
| `staging-tools.yml` | when its files change | by hand | unchanged |
| `th01-states.yml` | when its files change | push to main | not on the PR; runs on the merge to `main` when the same files change |
| `ui-check-staging.yml` | when its files change | by hand | unchanged |
| `uptime.yml` | never | schedule, by hand | unchanged |
| `watchdog-worker.yml` | when its files change | push to main, by hand | unchanged |
| `workers.yml` | when its files change | push to main, by hand | unchanged |
