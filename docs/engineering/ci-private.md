# CI private mode (CI-PRIVATE)

**Status: built, switched off.** Muheez plans to make `muheezokunade/wmt-v2` **private on GitHub Free** from
mid-January (#27, 18 Dec). Actions is free on a public repository. A private repository on Free gets **2,000 minutes
a month**, and GitHub rounds **each job** up to a whole minute. A private Free repository also has **no environments, no
branch protection, no required reviewers, and no secret or code scanning**. This page covers what private mode changes,
what it costs, the risks, and the switch-day checklist.

- **One switch:** the repository variable **`CI_MODE`**. Set it to `private` to turn private mode on. Delete it to go back
  to public mode, which is exactly today's CI. Private mode also works on a public repository, so it can be tried for
  free first (see the checklist).
- **No gate is removed.** Some gates run **after** the merge instead of on every push (below). Every one still runs on
  every change that touches its files.
- **Tested:** `scripts/ci/ci-private.test.mjs` and `scripts/ci/main-audit.test.mjs` run in `npm test`. They evaluate every
  `CI_MODE` condition in both modes (see "How it's tested").

The numbers come from the CI-TRIM measurements on #27 (18 Dec): Codex's 7-day table, plus every job run on 18 Dec after
the five CI-TRIM cuts (#535, #536, #537, #539, #542).

## What private mode changes

| | Public mode (today) | Private mode |
|---|---|---|
| **Every PR push** | everything below | `ci` (typecheck, lint, unit, build, audit), secret scan (gitleaks), the **Database gate** (`race-tests.yml`), the preview deploy, and the **390 px browser smoke** (B-17, UI-MOTION, files and every test member included). That's about 7.8 min a run for the smoke instead of 20.5. |
| **29 path-filtered gates** (A02, A03, A07, AP-01, AP-08, F06, F07, F10, F11, F12, F13, F19, F20) | on each PR push that touches their paths | **gate on main:** skipped on the PR, then started once (`gates-on-main.yml`) after the merge that touched their paths |
| **Every other path-filtered gate** (migrations, backups restore, the F13 old-app check, F15, F17, F18, F19 review, F21, the staging checks, and all the before-the-fix proof workflows) | on each PR push that touches their paths | **unchanged**. They use the PR's base commit, a staging environment, or a proof of "fails before the fix", so they stay on the PR |
| **Full browser matrix** (820, 1440, iPhone, Plain/Dawn/Dusk) | every PR push | **nightly at 01:40 Lagos**, only when `main` changed that day |
| `th01-states.yml`, `f01-local.yml` | on PRs that change their files | on the merge to `main` that changes the same files |
| **Superseded runs** | run to the end | a new push cancels the PR's older run, in 11 local-only workflows |
| `uptime.yml`, `job-health.yml` | every 10 minutes | **every 6 hours**. The watchdog Worker (a Cloudflare cron) and the external keyword monitor (`docs/runbooks/uptime.md`) watch minute to minute |
| `staging-cleanup.yml` | daily | weekly (Sundays) |
| **Environments** | `staging`, `production` | none: target-named repository secrets and variables (below) |
| **Production** | the environment's rules | **guard:** only from `main`, and only started by `muheezokunade` |
| **Branch protection** | the repo's settings | **`main-audit.yml`**, daily at 06:10 Lagos (below) |

### The risk of running gates after the merge

A gate that moved to `main` can now fail **after** its PR merged. Its run on `main` shows red, and the next morning's
main audit opens or updates the issue **"Main audit: a merge to main skipped a required check"**, which emails Muheez.
The same goes for the nightly browser run, `th01-states` and `f01-local`. **The rule:** a red check on `main` comes first.
Fix forward in a new PR before anything else merges, and don't deploy to production past it.

The checks that guard money and the database most directly stay on every PR push: **the Database gate** (pgTAP, every race
test, `scripts/races/`), migrations, the backups restore test, and `ci`.

### The main audit (the stand-in for branch protection)

Branch protection and rulesets aren't available on a private Free repository. `main-audit.yml` runs daily (private mode
only, and by hand in either mode). It looks at every commit on `main` from the last 25 hours and reports:
- a commit that reached `main` without a merged PR;
- a merged PR whose last head didn't pass **"Database gate"** and **"Type check, lint, test, build"** (the newest attempt
  decides);
- a failed run on `main` of anything private mode moved after the merge.

It opens one issue and then adds a comment to it each time, so there's never a pile of issues. It costs about 30 minutes a month.

## Secrets, variables and the production guard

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



## Minutes a month

At **5 changes a week** (about 22 PRs and 19 merges), 2.8 pushes a PR, every schedule at its **written** cadence:

| | minutes |
|---|---:|
| PR pushes: `ci`, secret scan, Database gate, preview deploy, 390 smoke | 1,050 |
| PR: the gates that stay on PRs (proofs, staging, base-commit checks) | 451 |
| Merges: today's `main` run (deploys, `ci`, Database gate, migrations) plus `gates-on-main` | 210 |
| Merges: the 29 gates on main, when their files changed | 95 |
| Merges: `th01-states` and `f01-local`, when their files changed | 59 |
| Backups: daily for staging and production, 3 a day for production, the weekly drill | 718 |
| The nightly full browser matrix (about 15 nights a month with a change) | 323 |
| `nightly-checks`, `a06-usage`, `retention`, `readiness`, `accounts`, `auth-config` (daily) | 405 |
| `uptime` and `job-health` every 6 hours | 240 |
| Main audit, weekly jobs | 61 |
| Manual staging runs (a quarter of the launch weeks') | 392 |
| **Total** | **≈ 4,000** |

**This doesn't fit 2,000.** Today GitHub delivers our public schedules only every few hours (for example, `uptime` ran 13
times in 7 days instead of about 1,000), so the scheduled jobs cost about 770 a month in practice. A private repository
can't count on that. **The scheduled jobs alone come to about 2,100 a month at their written cadence.** These are the
knobs, all Muheez's choice, since each one runs a safety job less often. None is built.

| Knob | Saves a month | What it costs |
|---|---:|---|
| Production backups 3 a day → 1 a day | ~270 | up to 24 h of data lost instead of 8 h |
| Staging backups daily → weekly | ~115 | staging only |
| Full browser matrix nightly → weekly | ~250 | a visual break found up to a week later |
| `nightly-checks`, `a06-usage`, `retention` daily → weekly | ~270 | usage or retention problems found up to a week later |
| `uptime`, `job-health` every 6 h → every 12 h | ~120 | GitHub's view is slower; the watchdog Worker and the keyword monitor still alert within minutes |
| 390 smoke off PRs (browser tests nightly only) | ~450 | a broken screen merges and is found that night |
| Fewer manual staging runs | up to ~390 | |

With **all** of them, the month is about **2,100 to 2,500**. **Honest summary: this repository doesn't fit GitHub Free's
2,000 minutes without running backups, monitoring and tests noticeably less often.** The other options:
- stay public (free);
- GitHub Pro, at 3,000 minutes and $4 a month;
- pay for the extra minutes, about **$12 a month** for 2,000 more at $0.006 each.

The next lever (B, after the beta), one shared database job a push for the gates that stay on PRs, saves about 200 more.

### If the minutes run out mid-month

With GitHub's default $0 spending limit, **every workflow stops** once the 2,000 minutes are used up: CI, the
**deploys** (staging and production), the backups, uptime and the main audit. Cloudflare and Supabase keep serving the
app; nothing new reaches them. **What to do:**
1. **Make the repository public again** (Settings → General → Change visibility). Actions are free at once, and
   everything runs again. Private mode keeps working while public, so `CI_MODE` can stay.
2. **Or wait** for the monthly reset, and run nothing that isn't urgent.
3. **Or raise the spending limit** (Settings → Billing) for the rest of the month.

Settings → Billing → Usage shows how much is left. Check it weekly for the first month.

## Switch-day checklist (Muheez)

**First, while the repository is still public (free):**
1. **Create every repository secret and variable in the names table above** (Settings → Secrets and variables → Actions →
   Repository). Copy each value from the matching environment. Values never go in a chat or a file.
2. **Set the repository variable `CI_MODE` = `private`.** Private mode now runs, still for free.
3. **Try it for a few days:**
   - a small PR: only the 390 browser job, `ci`, the Database gate, secret scan and the preview run;
   - push twice: the first browser run shows cancelled;
   - merge: `deploy.yml` deploys staging and production, `gates-on-main` starts the gates the merge touched, and the
     nightly browser run follows;
   - run `main-audit.yml` by hand: no issue, or an issue that's real;
   - any job that fails with an empty secret means a name in step 1 is missing.
4. **Production:** a deploy started by someone else, or from a branch, is refused by the guard. One by Muheez from
   `main` goes through.

**Then the switch, on a quiet day** (no PR waiting, no deploy running, no go-live or drill planned):

5. Settings → General → Danger Zone → **Change visibility → Private**.
6. The next merge deploys as in step 3. The next scheduled backup (03:30, 09:30, 15:30 or 21:30 Lagos) is green.
7. **A week later:** Settings → Billing → Usage. Compare it with the table above, and decide on the knobs.

**To switch back:** make the repository public again. To leave private mode as well, delete `CI_MODE`. The environments
and their secrets are still there, untouched.

## How it's tested

`scripts/ci/ci-private.test.mjs` (in `npm test`) reads every workflow and evaluates its `CI_MODE` conditions with a small
evaluator for GitHub's expression language (`==`, `!=`, `!`, `&&`, `||`, `format()`, `secrets[…]`, `vars[…]`). It checks
that:
- `CI_MODE` is only ever compared with `private`;
- **public mode is unchanged:**
  - every PR job runs;
  - nothing is cancelled or queued;
  - every job keeps its environment and reads the same secret and variable names;
  - the private-only runs (nightly, `main`, main audit, gates-on-main) are skipped;
  - schedules run as before.
- **in private mode:**
  - only the moved workflows skip PRs, and each runs on `main` on its own paths;
  - no other gate is skipped or cut down;
  - every job with an environment drops it and reads `STAGING_<name>`/`PRODUCTION_<name>` for its target;
  - every job that can reach production starts with the guard, which lets production through only from `main`, started
    by `muheezokunade` (run against its real script);
  - `gates-on-main.sh` reads each gate's paths exactly as YAML does, and starts exactly the gates a merge touched (in a
    throwaway git repository);
- no before-the-fix proof workflow is edited;
- this page lists every workflow and every secret and variable name to create.

`scripts/ci/main-audit.test.mjs` covers the audit's decisions: a missing or failed required check, a re-run, a commit
with no PR, and a failed after-merge check.

## Every workflow

Generated from `.github/workflows` on 18 Dec (`actionlint.yml` added 19 Dec). The test fails if a workflow is missing from this list.

| Workflow | On a pull request | Also runs | Private mode (`CI_MODE=private`) |
|---|---|---|---|
| `a01-day-close-sync.yml` | when its files change | - | unchanged |
| `a02-family-space.yml` | when its files change | push to a-02-*, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `a03-cron-count.yml` | when its files change | push to a-03-*, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `a03-notification-claim.yml` | when its files change | - | unchanged |
| `a05-one-checkout.yml` | when its files change | - | unchanged |
| `a06-usage.yml` | when its files change | schedule, by hand | no environment; `STAGING_`/`PRODUCTION_` names; production guard |
| `a07-eight-digit-codes.yml` | when its files change | push to a-07-eight-digit-codes*, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `a07-gender-lock.yml` | when its files change | push to a-07-gender-*, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `a07-member-roles.yml` | when its files change | push to a-07-*, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `accounts.yml` | when its files change | schedule, by hand | no environment; `STAGING_`/`PRODUCTION_` names |
| `actionlint.yml` | when a workflow or its check changes | push to main (same paths), by hand | unchanged (about a minute, no secrets) |
| `alert-drill.yml` | never | by hand | unchanged |
| `ap01-readiness.yml` | when its files change | push to ap-01-readiness*, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `ap06-regression.yml` | when its files change | push to main | unchanged |
| `ap06-report.yml` | never | workflow_run | unchanged |
| `ap08-claim-sizes.yml` | when its files change | push to ap-08-claim-*, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `ap08-pending-claim.yml` | when its files change | push to ap-08-pending-*, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `ap08-producers.yml` | when its files change | - | unchanged |
| `auth-config.yml` | when its files change | push to main, schedule, by hand | no environment; `STAGING_`/`PRODUCTION_` names; production guard |
| `backups.yml` | when its files change | schedule, by hand | no environment; `STAGING_`/`PRODUCTION_` names; production guard |
| `ci.yml` | every push | push to main | unchanged |
| `d08-test-push.yml` | when its files change | by hand | unchanged |
| `d21-slept-off-race.yml` | when its files change | - | a new push cancels the PR's older run |
| `dependency-audit.yml` | never | push to f-19-dependency-*, schedule, by hand | unchanged |
| `deploy.yml` | every push | push to main | no environment; `STAGING_`/`PRODUCTION_` names; production guard |
| `e2e-local.yml` | every push | schedule, by hand | 390 px smoke on the PR; the full matrix nightly when `main` changed |
| `f01-local.yml` | when its files change | push to main, by hand | on the merge to `main` instead of the PR, same paths |
| `f03-day-close.yml` | when its files change | push to f03-batched-day-close | unchanged |
| `f04-coin-guard.yml` | when its files change | - | unchanged |
| `f05-reversal.yml` | when its files change | - | a new push cancels the PR's older run |
| `f06-signin-email.yml` | when its files change | push to f-06-*, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `f07-first-run-grace.yml` | when its files change | push to f-07-not-due-yet*, by hand | unchanged |
| `f07-heartbeat.yml` | when its files change | - | a new push cancels the PR's older run |
| `f07-job-health.yml` | when its files change | push to f-07-health-*, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `f09-provider-reconciliation.yml` | when its files change | - | unchanged |
| `f09-reconciliation-ui.yml` | when its files change | - | unchanged |
| `f10-admin-mfa.yml` | when its files change | push to f-10-*, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `f10-refund-aal2.yml` | when its files change | push to f-10-refund-*, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `f11-abuse.yml` | when its files change | push to f-11-abuse-*, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `f11-export-limit.yml` | when its files change | push to f-11-export-*, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `f11-rate-limits.yml` | when its files change | push to f-11-*, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `f11-sign-in-limits.yml` | when its files change | push to f-11-sign-in-*, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `f11-turnstile.yml` | when its files change | by hand | unchanged |
| `f11-verify-limit.yml` | when its files change | push to f-11-verify-*, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `f12-wmt-assumptions.yml` | when its files change | push to f-12-*, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `f13-deploy-queue.yml` | when its files change | push to f-13-deploy-queue* | unchanged |
| `f13-feature-flags.yml` | when its files change | push to f-13-feature-*, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `f13-migrations-queue.yml` | when its files change | - | unchanged |
| `f13-old-app-compat.yml` | when its files change | push to f-13-compat-*, f-13-old-app-*, by hand | unchanged |
| `f13-release-gate.yml` | when its files change | push to f-13-release-* | unchanged |
| `f13-rollback-drill.yml` | never | push to f-13-rollback-drill | no environment; `STAGING_`/`PRODUCTION_` names |
| `f13-smoke-regression.yml` | when its files change | - | a new push cancels the PR's older run |
| `f15-budget.yml` | when its files change | - | a new push cancels the PR's older run |
| `f17-local-resilience.yml` | when its files change | - | a new push cancels the PR's older run |
| `f17-success-after-reversal.yml` | when its files change | - | unchanged |
| `f18-01-buddy-lock.yml` | when its files change | - | unchanged |
| `f18-03-miss-item-lock.yml` | when its files change | - | unchanged |
| `f18-05-leave-lock.yml` | when its files change | - | unchanged |
| `f18-08-10-regressions.yml` | when its files change | by hand | unchanged |
| `f18-11-cancel-race.yml` | when its files change | - | unchanged |
| `f18-12-duplicate-checkout.yml` | when its files change | - | unchanged |
| `f18-ledger-integrity.yml` | when its files change | - | a new push cancels the PR's older run |
| `f19-anon-execute.yml` | when its files change | - | a new push cancels the PR's older run |
| `f19-api-access.yml` | when its files change | push to f-19-api-*, f-20-api-*, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `f19-file-content.yml` | when its files change | push to f-19-file-*, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `f19-findings.yml` | when its files change | push to f-19-*, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `f19-key-rotation-drill.yml` | never | push to f-19-key-rotation-drill, by hand | no environment; `STAGING_`/`PRODUCTION_` names |
| `f19-r1-invite-role.yml` | when its files change | - | unchanged |
| `f19-r2-removed-members.yml` | when its files change | - | unchanged |
| `f19-r4-gender-space.yml` | when its files change | - | unchanged |
| `f19-r5-platform-pause.yml` | when its files change | - | unchanged |
| `f19-r6-exit-grants.yml` | when its files change | - | unchanged |
| `f19-review.yml` | when its files change | push to f-19-review-* | a new push cancels the PR's older run |
| `f19-safe-path.yml` | when its files change | push to f-19-safe-path, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `f19-session.yml` | when its files change | push to f-19-session-*, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `f20-notifications.yml` | when its files change | push to f-20-notifications, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `f20-quiet-hours.yml` | when its files change | push to f-20-quiet-hours, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `f20-reminder-currency.yml` | when its files change | push to f-20-reminder-currency, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `f20-space-plan.yml` | when its files change | push to f-20-space-plan, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `f20-three-spaces.yml` | when its files change | push to f-20-*, by hand | gate on main: skips the PR, started once after the merge that touched its paths |
| `f21-incident-plan.yml` | when its files change | push to f-21-incident-* | a new push cancels the PR's older run |
| `g03-rapid-taps.yml` | when its files change | by hand | unchanged |
| `gates-on-main.yml` | never | push to main | new: starts the gates on main after each merge (private mode only) |
| `go-live.yml` | never | by hand | no environment; `STAGING_`/`PRODUCTION_` names; production guard |
| `job-health.yml` | never | schedule, by hand | scheduled every 6 hours instead of every 10 minutes; no environment; `STAGING_`/`PRODUCTION_` names |
| `main-audit.yml` | never | schedule, by hand | new: daily audit of merges to `main` (private mode only) |
| `mg02-compare.yml` | when its files change | by hand | unchanged |
| `migration-dry-run.yml` | never | schedule, by hand | no environment; `STAGING_`/`PRODUCTION_` names |
| `migrations.yml` | when its files change | push to main, by hand | no environment; `STAGING_`/`PRODUCTION_` names; production guard |
| `move-me.yml` | never | by hand | no environment; `STAGING_`/`PRODUCTION_` names; production guard |
| `nightly-checks.yml` | when its files change | schedule, by hand | no environment; `STAGING_`/`PRODUCTION_` names |
| `production-readiness.yml` | never | by hand | no environment; `STAGING_`/`PRODUCTION_` names; production guard |
| `quran-worker.yml` | when its files change | push to main | no environment; `STAGING_`/`PRODUCTION_` names |
| `race-tests.yml` | every push | push to main, by hand | a new push cancels the PR's older run |
| `reader-speed.yml` | when its files change | by hand | unchanged |
| `readiness.yml` | never | schedule, by hand, issues, workflow_run | unchanged |
| `registration-worker.yml` | when its files change | push to main, by hand | no environment; `STAGING_`/`PRODUCTION_` names |
| `regression-walk.yml` | never | by hand | no environment; `STAGING_`/`PRODUCTION_` names |
| `retention.yml` | when its files change | schedule, by hand | no environment; `STAGING_`/`PRODUCTION_` names; production guard |
| `secret-scan.yml` | every push | push to main, f-19-secret-*, by hand | unchanged |
| `staging-auth-triage.yml` | when its files change | by hand | no environment; `STAGING_`/`PRODUCTION_` names |
| `staging-checks.yml` | when its files change | by hand | no environment; `STAGING_`/`PRODUCTION_` names |
| `staging-cleanup.yml` | when its files change | schedule, by hand | scheduled weekly instead of daily; no environment; `STAGING_`/`PRODUCTION_` names |
| `staging-cron.yml` | when its files change | push to main, by hand | unchanged |
| `staging-fixtures.yml` | when its files change | by hand | no environment; `STAGING_`/`PRODUCTION_` names |
| `staging-jobs.yml` | when its files change | by hand | no environment; `STAGING_`/`PRODUCTION_` names |
| `staging-proofs.yml` | when its files change | by hand | no environment; `STAGING_`/`PRODUCTION_` names |
| `staging-tools.yml` | when its files change | by hand | no environment; `STAGING_`/`PRODUCTION_` names |
| `th01-states.yml` | when its files change | push to main | on the merge to `main` instead of the PR, same paths |
| `ui-check-staging.yml` | when its files change | by hand | no environment; `STAGING_`/`PRODUCTION_` names |
| `uptime.yml` | never | schedule, by hand | scheduled every 6 hours instead of every 10 minutes |
| `watchdog-worker.yml` | when its files change | push to main, by hand | no environment; `STAGING_`/`PRODUCTION_` names |
| `workers.yml` | when its files change | push to main, by hand | no environment; `STAGING_`/`PRODUCTION_` names; production guard |
