# WMT v2 architecture (F-16)

**Current as of 17 Dec 2026 (#269).** First written 13 Dec by Builder (Claude). One page to start from: how the system is put
together, where each rule lives, and what we know is weak. It points at code and decisions instead of
copying them. The rules themselves are in **07 App Spec Part C** and the **Decisions tab** of the tracker;
a decision overrides this page. `scripts/engineering/architecture-check.mjs` fails CI when a Worker,
a workflow or an app area exists that this page doesn't name, or when a section below is missing.
Who owns what: [ownership.md](ownership.md).

## System

WMT v2 is a mobile-first web app (installable PWA) for accountability groups called **Spaces**; WMT itself
is the first Space. It has four parts, all on free or near-free tiers (Dec-01; production moves to the paid
Supabase organisation before go-live, #27 13 Dec):

| Part | What | Where |
|---|---|---|
| App | React 18 + Vite + TypeScript, React Router 7, TanStack Query; service worker for offline and push | `src/`, `public/push-sw.js`, Cloudflare Pages (`wmt-v2.pages.dev`, `app.wemovetomorrow.com`) |
| Database and auth | Supabase Postgres (RLS on every table), Supabase Auth, pg_cron | `supabase/migrations` (143 files), `supabase/tests/database` (pgTAP) |
| Workers | Cloudflare Workers for anything that needs a secret or an outside service | `workers/` |
| Automation | GitHub Actions: CI, deploys, migrations, backups, staging proofs, checks | `.github/workflows` |

The **database is the source of truth for every rule that changes points, money or obligations** (day
scoring, coins, XP, belts, missed-day items, payments). The app shows and asks; the database decides. The
app repeats a few rules only to answer instantly (see Known debt).

**App areas** (`src/routes`): Today and the tick sheet (`src/routes/today`), Close your day
(`src/routes/close`), Goals and Plan the month (`src/routes/goals`), Community, the feed and Buddy Family
(`src/routes/community`, `src/routes/feed`, `src/routes/tabs`), Seasons (`src/routes/seasons`), the weekly
story (`src/routes/story`), Grow: Qur'an, courses and money (`src/routes/quran`, `src/routes/learn`,
`src/routes/money`, `src/routes/donations`), missed days and grace (`src/routes/missed`,
`src/routes/grace`), certificates (`src/routes/certificates`), medals (`src/routes/medals`, behind `VITE_MEDALS`), adhkaar under Grow (`src/routes/adhkaar`, behind `VITE_ADHKAAR`; the texts are copied by `scripts/adhkaar/copy.mjs`, and the place is kept on the phone only), the coin shop (`src/routes/shop`, behind the `coin_shop` flag), starting a Space (`src/routes/spaces`, behind the `create_space` flag), the merch store (`src/routes/store`, public, behind the `merch_store` flag), the inbox (`src/routes/notifications`),
You and Settings (`src/routes/you`), the welcome (`src/routes/welcome`), our manifesto on the website, in Settings and as the welcome's last step (`src/routes/manifesto`), sign-in (`src/routes/auth`),
admin (`src/routes/admin`), public pages and the website (`src/routes/public`, `src/routes/website`), and
`/dev/*` previews with sample data (`src/routes/dev`). Routes are lazy. CI adds up all the JavaScript each opening
downloads (`scripts/check-bundle-size.mjs`): the website and sign-in at most 200 KB compressed; Today is over that and held at 230 KB until it is lighter.

## Database

- **Tenancy: one Postgres, every member table carries `space_id`.** RLS policies check membership through
  `private.is_member(space)`, `private.has_role(space, roles)` and `private.current_user_id()`.
  `supabase/tests/database/01_space_isolation.test.sql` proves one Space can't read or write another's rows,
  and covers every new table. A member in two Spaces is tested by `api-access.mjs` (F-19, #315) and A-02.
- **Two schemas besides `public`:** `private` (helpers, triggers, rate limits, job state; no grants to
  `anon` or `authenticated`) and `migration` (the move from the old app; only the database owner).
- **Ledgers, then balances.** `coin_ledger` and `xp_ledger` are append-only (corrections are reversing
  rows); `member_stats` (coins, XP, streak) is maintained from them by triggers and checked by
  `private.stats_drift()` and `read_ledger_integrity()` (F-18). Belts are rows in `member_belts`, reached
  once and never removed (DEC-13).
- **The day engine** (`20261209090000_day_engine.sql` and later): `task_days` hold ticks (each with a
  `mutation_id`, so a retry never counts twice); `private.close_member_day` scores a day into `day_results`
  (perfect, met at the Space standard, missed, or leave/free/no tasks), pays day coins and XP, and raises
  missed-day items (`miss_items`). A late tick (made before the day's lock and
  arriving within 14 days of it, SYNC-LATER) re-scores with reversing rows, and never turns a day that counted into a miss.
- **Functions** are `security definer`, `set search_path = ''`, check the caller and revoke `public` and
  `anon` (`docs/security/f19-definer-inventory.md`; `f19-anon-execute.yml` fails if a definer function
  in `public` is executable by `anon`).
- **Migrations** are forward-only, named `YYYYMMDDHHMMSS_name.sql`, applied by CI only (staging on merge,
  production through `migrations.yml`/`go-live.yml` with Muheez). Staging refuses one older than main's
  newest; numbers are claimed on #27.

## Data flows

- **A tick:** Today → confirm sheet (Dec-39) → the app updates the ring at once and queues the tick in
  `localStorage` (`wmt.pending-ticks.v1`, `src/lib/ticks.ts`) → RPC writes `task_days` → when the day locks
  (11pm member time, DEC-19), `close_due_days` (pg_cron, every minute, in bounded batches, F-03) scores it. Offline ticks sync later.
- **Close your day:** `save_journal_entry` → `journal_entries` (private by default, shared per entry, D-18)
  → `close_day` XP once per day.
- **Missed day:** the engine raises the member's voice note, the buddy's note and the donation
  (`miss_items`, DEC-14); bail-outs, pardons (panel, DEC-18), extensions (owner only, Dec-52) and grace
  (`src/routes/grace`) change them; overdue items pause ticking (DEC-21).
- **Notifications:** `private.queue_due_notifications` (pg_cron) writes the outbox (`notifications`, one
  row per dedupe key; quiet hours; 3 in any 24 hours except urgent) → the notify Worker claims, pushes (VAPID web
  push) and reports. The inbox reads the same rows.
- **Files** (voice notes, images): the app asks the files Worker for a signed upload to R2; rows in
  `files`. How long each kind is kept: `scripts/retention/kinds.py` (Dec-54).
- **Payments:** see Payments.
- **The move from the old app:** `docs/migration-map.md` (MG-01/MG-02).

## Service dependencies

| Service | Used for | Called from | If it's down |
|---|---|---|---|
| Supabase (Postgres, Auth, PostgREST) | everything | app, Workers, Actions | the app shows cached data and queues ticks |
| Cloudflare Pages / Workers / R2 | app hosting, Workers, files | — | Workers fail closed (no payment starts, no upload) |
| Paystack (test mode until B-15) | membership payments, renewals, refunds | payments Worker | checkout says so; the sweep and nightly reconcile catch up |
| Web push services (Apple, Google, Mozilla) | notifications | notify Worker | the inbox still has every notification |
| Aladhan | prayer times (G-17) | app | cached times or a clear "couldn't load" note |
| Quran Foundation API | the Mushaf reader (G-15/G-16) | quran Worker | the reader says so |
| Anthropic | the coach's replies ("Plan with me") | coach Worker | "The coach is resting" or "couldn't answer"; distress still gets our own screen |
| Sentry (EU) | errors from the app and Workers | app, `workers/shared/sentry.ts` | nothing user-facing |
| UptimeRobot / Actions uptime | uptime alerts | outside / `uptime.yml` | — |
| Email (Supabase Auth's sender) | sign-in codes | Supabase | sign-in by Google still works (F-06) |

## Authentication and authorisation

- **Sign-in:** Supabase Auth, email one-time code (8 digits since A-07; Cloudflare Turnstile in front of "send me a code", F-11) and Google (DEC-06). No
  passwords. Sessions in `localStorage` (`wmt-auth`) with "Stay signed in on this phone"; Sign out ends that device's session, "Sign out everywhere" (Settings) ends them all, on
  the server too (F-19, #317).
- **Roles per Space:** owner, admin, member (`memberships.role`). **Owners and admins must pass TOTP
  (`aal2`)** for admin rights; at `aal1` they count as members (F-10, #307); the payments Worker checks `aal2`
  before a refund (#328). Role changes go only through `set_member_role`, owner at aal2, audited (A-07, #345).
- **Authorisation lives in the database:** RLS on every table, and checks inside each function. The app's
  `AdminMfaGate` only hides screens. Workers check the member's token with `/auth/v1/user` and then pass
  that user id to service-role functions; they never trust a user id from the browser.
- **Rate limits:** `private.rate_limit_rules` (uploads, checkouts, data export, payment verify, test pushes,
  certificate checks) and Supabase Auth's own limits (`supabase/auth.json`).

## Payments

- **One Paystack account (WMT's), test keys only until go-live (B-15); WMT pays Space owners outside the
  app** (Dec-55). Fees per Space plan (`plans`, `subscriptions`); WMT absorbs the Paystack fee (Dec-02);
  owners and admins pay nothing (Dec-46).
- **Start:** the app asks the payments Worker (`/v1/checkout`, `/v1/card/update`) → the Worker checks the
  token, opens an invoice and a pending payment, initialises Paystack → Paystack Popup in the app.
  **Nothing is granted until the verified webhook** (`/v1/paystack/webhook`, signature-checked, idempotent)
  applies the payment.
- **Renewals and retries** charge the saved authorisation from the Worker's cron; trials end on day 10 with
  5 days' grace (Dec-20, Dec-47); `block_lapsed_memberships` (pg_cron) pauses ticking after grace.
- **Safety nets:** `verifyReturn` on the return page, the PAY-08 pending sweep, nightly reconciliation
  against Paystack (PAY-05), refunds by an owner/admin at aal2 (A-03, F-10), webhook replay protection
  (PAY-03). Payment records outlive a deleted account without personal data for 6 years (Dec-32).

## Background jobs

| Where | Job | When |
|---|---|---|
| pg_cron | `close_due_days` (score locked days) | every minute |
| pg_cron | `queue_due_notifications` | 5, 20, 35, 50 past each hour |
| pg_cron | `trial_payments`, `block_lapsed_memberships`, `renewal_reminders`, `expire_pardons`, `queue_learn_milestones`, `post_family_prompts` (each Space's own Monday and Thursday morning, F-20) | hourly |
| pg_cron | `expire_extension_requests` | every 10 minutes |
| pg_cron | `end_cancelled_memberships` | daily |
| pg_cron | clean-up: `wmt-coach-cleanup` (coach conversations over 30 days old, 03:45 UTC), `wmt-a06-prune` (job receipts over 30 days old, 04:25 UTC), `wmt-aud08-cron-history` (pg_cron's own history, 04:35 UTC); see `docs/runbooks/a06-database.md` | daily |
| pg_cron, staging only | the same jobs on lighter schedules (`scripts/staging/light-cron.sql`, `staging-cron.yml`) | hourly for the day close |
| Worker cron (production only, A-03) | notify: claim and push; payments: one job per minute (retries, renewals, sweep, reconcile at 00:32 UTC) | every minute |
| Worker cron (staging and production) | watchdog: `read_job_health()`, and Sentry emails Muheez when a job is late or failing (AUD-05) | every 5 minutes |
| Other staging Workers | no crons (Workers Free allows 5 per account); run on demand with `staging-jobs.yml` | — |
| Actions | `job-health.yml` (pg_cron health, ledger check), `uptime.yml` | every 10 minutes asked for; GitHub ran them once or twice a day in December |
| Actions | `backups.yml` (encrypted to R2), `accounts.yml`, `retention.yml`, `auth-config.yml`, `a06-usage.yml`, `staging-cleanup.yml`, `nightly-checks.yml` (migration drift, backup age, stale schedules), `readiness.yml` (the pinned readiness issue) | daily |
| Actions | `migration-dry-run.yml` (Mondays), `dependency-audit.yml` (Mondays) | weekly |

Each job is safe to run twice (dedupe keys, `on conflict`, leases). Job health is read from
`private.job_expectations` and `read_job_health()` (F-07).

## Deployment

- **Every change is a pull request**; the Reviewer merges; nobody else does. CI (`ci.yml`): type check,
  lint, unit tests, build, bundle budget; `migrations.yml`: every migration on a fresh database, the whole
  pgTAP suite, a dry run against staging; `deploy.yml`: a Pages preview per PR; `e2e-local.yml`: the browser
  tests at 390, 820 and 1440 px on a Supabase inside the runner, never staging (AP-04); `workers.yml`: Worker tests (staging from main; the files Worker goes to production with the app's release).
- **Staging** gets every merge: migrations, Workers (`workers.yml`, `quran-worker.yml`,
  `registration-worker.yml`) and the app. **Production** only through `go-live.yml` steps and
  `migrations.yml` (target production), run by Muheez, plus the main build that the release gate
  (`f13-release-gate.yml`, smoke and rollback) and `LIVE_WORKERS` control.
- **Dawn and Dusk** (TH-01) show when the app is built with `VITE_LOOKS=true` (`src/lib/looks.ts`), as previews and
  production are. A member who hasn't chosen starts in Auto. The repository variable `LOOKS_OFF` set to `true`, then a new
  `main` build, puts everyone back on Plain.
- **Feature switches without a deploy:** `LIVE_WORKERS` (which production Workers the app uses),
  `STAGING_DISABLED_CAPABILITIES`, and per-Space pauses for checkouts and uploads (F-13, #350).
- Runbooks: `docs/runbooks/go-live.md`, `migration-switch.md`, `backups.md`, `deployment-safety.md`,
  `credential-rotation.md`.

## Security boundaries

- **The browser holds only the public anon key and the member's own token.** Anything with a secret
  (service key, Paystack secret, VAPID private key, R2 keys, Quran Foundation client) lives in a Worker or
  in GitHub environment secrets. `gitleaks` and GitGuardian scan every PR (`secret-scan.yml`).
- **Staging and production are separate projects and environments.** Workflows refuse the production
  project ref unless they are production workflows; pull request code runs only against staging.
- **Service-role functions** (`claim_notifications`, `start_test_push`, `begin_membership_payment`, ...)
  are executable by `service_role` only; Workers pass the user id they got from Auth.
- **Old app:** read-only role `wmt_migration_ro`; never written (Dec-49).
- **Personal data:** Sentry gets no headers, bodies, cookies, query strings or user; logs print counts,
  not names or emails; staging uses synthetic members only.
- **CORS:** each Worker allows the app's origins and, on staging only, pull request previews.

## Decisions and trade-offs

- **Postgres does the rules (RLS, triggers, definer functions) instead of an API server.** One place to
  enforce, testable with pgTAP, no server to run. Cost: SQL that is long and harder to review; migrations
  that redefine functions (see Known debt).
- **Free tiers where they're enough** (Dec-01, Workers Free, Supabase Free on staging): 5 crons per account and
  50 subrequests per Worker run shape the jobs (A-03, AP-08). Production has been on Supabase Pro since
  15 December 2026; staging stays on Free and every Worker on Workers Free (`docs/engineering/scale-gates.md`).
- **Ledgers, not balances** (G-03): exact rebuilds and audits; costs more rows (retention, A-06).
- **Offline-first ticks with a 14-day sync window** (DEC-22; AUD-01 cut it to 2 hours, SYNC-LATER put it back on
  27 Dec 2026): a tick made before the day's lock counts if it arrives within 14 days of it. One made after the lock is
  refused unless I slept off reopened the day. The phone sends its present time too, so a clock more than 5 minutes out is
  corrected. A tick time made up on purpose still can't be ruled out, so admins see every late tick from the last 90 days.
- **Web push, not native apps:** one codebase; iPhone needs the Home Screen install (iOS 16.4+).
- **One Paystack account, owners paid outside the app** (Dec-55): no subaccounts to manage; manual payouts.
- **Synthetic e2e members per PR and per run** instead of shared fixtures: no races between PRs; costs
  setup time and cleanup rules.

## Known debt

From the codebase review for F-16 (13 Dec). Each has a file reference; the first three have a guard in CI.

1. **Import cycle in the payments Worker: fixed (MT-03).** `rpc`, `serviceHeaders`, `verify` and `Env` moved to `backend.ts`.
   `scripts/engineering/import-cycles.mjs` carries no known cycle now and fails on any new one.
2. **Belt thresholds in two places:** `src/lib/beltDefinitions.ts` and `private.belt_lines()`. Guarded by
   `src/lib/belts.contract.test.ts`, which fails when they differ.
3. **The day score is computed twice:** `score()` in `src/lib/today.ts` for the instant ring and
   `private.close_member_day` for the real result. Same rule (perfect, the Space standard, a missed MUST),
   two languages. Guarded by one table of cases that both sides run: `src/lib/score.contract.test.ts` and
   `supabase/tests/database/f16_day_score_contract.test.sql`.
4. **Worker HTTP helpers copied per Worker:** the preview-origin check (in `workers/registration`,
   `workers/files`, `workers/payments`, `workers/quran`, `scripts/preview-smoke.mjs`), CORS replies and
   the Supabase service-key headers (`workers/payments/src/handler.ts`, `reconcile.ts`,
   `workers/notify/src/sender.ts`). `workers/shared/` (Sentry, #370) is the place for them.
5. **Script helpers copied:** about 15 scripts build the same service-key headers, and four
   (`e2e/setup-member.mjs`, `e2e/setup-signup.mjs`, `scripts/staging/proofs/account.mjs`,
   `scripts/staging/fixtures/account.mjs`) repeat the admin sign-in-link session. One helper in
   `e2e/helpers/` would do.
6. **Functions redefined across migrations:** `private.queue_due_notifications` is defined in three
   migrations, and `migration.run_history` is renamed and wrapped seven times. Correct, but the current
   body of a function is only found by reading the latest migration that touches it. Mitigation: the
   F-19 inventory (`docs/security/f19-definer-inventory.md`, `definer-catalog.sql`) lists the definer
   functions; reading the live definition is `select pg_get_functiondef('schema.name'::regproc)`.
7. **Two rate-limit styles:** counters (`private.rate_limit_hit`) and row counts
   (`private.rate_limit_rows`). Both are in `private.rate_limit_rules`; fine, but pick one for new limits
   (counters).
8. **Many per-finding workflows** (`f*.yml`, `a*.yml`) that each start a local Supabase: good evidence
   while hardening, but slow and repetitive. Fold the lasting ones into `migrations.yml`/`ci.yml` after
   launch.

No needless abstraction stood out: the app has thin `src/lib/*` data modules over Supabase and plain
components; Workers are small handlers.

## Index: Workers, workflows and app areas

Every Worker, every workflow and every app area must be named on this page (checked in CI).

**Workers:** `workers/files` (signed R2 uploads and downloads), `workers/payments` (Paystack: checkout,
webhook, renewals, retries, sweep, reconcile, refunds), `workers/notify` (web push sender, Send a test),
`workers/watchdog` (is every scheduled job on time?),
`workers/push-sink` (staging only: a fake push service for the F-02 delivery drill, stores nothing),
`workers/quran` (Mushaf reader proxy to the Quran Foundation API), `workers/registration` (website sign-ups
for 2027 seasons), `workers/coach` ("Plan with me": the only thing in WMT that calls an AI model, `coach-plan.md`),
and `workers/shared` (code shared by the Workers: Sentry).

**App areas:** `src/routes/adhkaar`, `src/routes/admin`, `src/routes/auth`, `src/routes/certificates`, `src/routes/close`,
`src/routes/community`, `src/routes/dev`, `src/routes/donations`, `src/routes/feed`, `src/routes/goals`,
`src/routes/grace`, `src/routes/learn`, `src/routes/manifesto`, `src/routes/medals`, `src/routes/missed`, `src/routes/money`,
`src/routes/notifications`, `src/routes/public`, `src/routes/quran`, `src/routes/seasons`, `src/routes/shop`, `src/routes/spaces`,
`src/routes/store`, `src/routes/story`, `src/routes/tabs`, `src/routes/today`, `src/routes/website`, `src/routes/welcome`,
`src/routes/you`.

**Workflows** (`.github/workflows`):

| Group | Workflows |
|---|---|
| Build and deploy | `ci.yml`, `deploy.yml`, `undo-release.yml` (by hand: puts an earlier release of the app back), `sign-in-timing.yml` (by hand: how long Supabase takes to answer a code request), `workers.yml`, `quran-worker.yml`, `registration-worker.yml`, `watchdog-worker.yml`, `migrations.yml`, `db-functions.yml` (each function's current body, on the `db-functions` branch), `race-tests.yml` (every two-session test, on each migration), `pretend-day.yml` (one made-up day on the release's own database, by hand before a release), `go-live.yml`, `e2e-local.yml` (three parts of the browser suite and a pictures job, each with its own local Supabase from `.github/actions/e2e-local-stack`, joined by the required check), `e2e-report.yml` (its result comment and screenshots, after it ends), `th01-pictures.yml` (TH-01's captures, after `th01-states.yml` ends) |
| Operations | `backups.yml`, `retention.yml`, `accounts.yml`, `auth-config.yml`, `job-health.yml`, `uptime.yml`, `a06-usage.yml`, `dependency-audit.yml`, `secret-scan.yml`, `nightly-checks.yml`, `slow-queries.yml` (AP-05: once a week, the slowest queries on staging, by our own names), `readiness.yml`, `ap06-report.yml` (opens an issue when a check fails on main), `alert-drill.yml`, `production-readiness.yml` (AUD2-10: run by hand, read-only: production's secrets by name, Workers, watchdog, newest backup, migrations dry run and sign-in settings, as one pass/fail table), `actionlint.yml` (AUD3-ACTIONLINT: lints every workflow when one changes, so one GitHub would refuse fails its pull request) |
| Staging tools | `staging-checks.yml`, `staging-cleanup.yml`, `staging-fixtures.yml`, `staging-jobs.yml`, `staging-proofs.yml`, `staging-tools.yml`, `staging-cron.yml` (lighter schedules), `staging-auth-triage.yml` (read-only), `load-staging.yml` (the 1,000-member load test, by hand, on the Reviewer's word), `qf-tafsir-range-check.yml` (the range and length of Ibn Kathir's passage for Al-Humazah and Al-Feel: ranges only, by hand), `qf-sync-check.yml` (whether Quran Foundation's Content Sync answers our staging client: status codes only, by hand) |
| Migration from the old app | `address-check.yml` (the main address on the morning of 29 December, by hand: `before` and `after`, reads only, DNS as same or changed; `docs/runbooks/main-address.md` part F), `migration-dry-run.yml`, `mg02-compare.yml`, `rest-move.yml` (REST-MOVE on made-up people, in a local database: the old app's deactivated accounts with real records, switched off), `move-me.yml` (production, by hand, Muheez approves each run), `update-rehearsal.yml` (a night's database updates on a throwaway copy of staging or production first; counts, times and error codes only), `old-app-lookup.yml` (by hand: one reviewed read-only file on the old app, its output encrypted), `old-app-copy.yml` (OLD-COPY: the old app's full private copy, encrypted, with a proof; practice on made-up data on each change, the real one by hand from `main` in production, counts only) |
| Measurement | `reader-speed.yml` (the Qur'an reader on slow 4G), `th01-states.yml` (Dawn and Dusk: unseen states, admin, Safari's engine and accessibility), `coach-walk-staging.yml` (the coach from start to end on a PR's staging preview, by the label `coach-walk`), `ui-check-staging.yml` (every page at 390 px on a PR's staging preview, as a synthetic member and admin, in Dawn, Dusk, Plain and Auto; and every sheet and pop-up in Dawn, Dusk and Plain, sending staging nothing but reads), `regression-walk.yml` (run by hand before each go-live and launch step: switched-off features stay hidden and refused on a PR's staging preview, for a synthetic member and admin at 390 px) |
| Hardening evidence (one per finding) | `a01-day-close-sync.yml`, `a02-family-space.yml`, `a03-cron-count.yml`, `a03-notification-claim.yml`, `a05-one-checkout.yml`, `a07-eight-digit-codes.yml`, `a07-gender-lock.yml`, `a07-member-roles.yml`, `ap01-readiness.yml`, `ap06-regression.yml`, `ap08-claim-sizes.yml`, `ap08-pending-claim.yml`, `ap08-producers.yml`, `d08-test-push.yml`, `d21-slept-off-race.yml`, `f01-local.yml`, `f03-day-close.yml`, `f04-coin-guard.yml`, `f05-reversal.yml`, `f06-signin-email.yml`, `f07-first-run-grace.yml`, `f07-heartbeat.yml`, `f07-job-health.yml`, `f09-provider-reconciliation.yml`, `f09-reconciliation-ui.yml`, `f10-admin-mfa.yml`, `f10-refund-aal2.yml`, `f11-abuse.yml`, `f11-export-limit.yml`, `f11-rate-limits.yml`, `f11-sign-in-limits.yml`, `f11-turnstile.yml`, `f11-verify-limit.yml`, `f12-wmt-assumptions.yml`, `f13-deploy-queue.yml`, `f13-feature-flags.yml`, `f13-migrations-queue.yml`, `f13-old-app-compat.yml`, `f13-release-gate.yml`, `f13-rollback-drill.yml`, `f13-smoke-regression.yml`, `f15-budget.yml`, `f17-local-resilience.yml`, `f17-success-after-reversal.yml`, `f18-01-buddy-lock.yml`, `f18-03-miss-item-lock.yml`, `f18-05-leave-lock.yml`, `f18-08-10-regressions.yml`, `f18-11-cancel-race.yml`, `f18-12-duplicate-checkout.yml`, `f18-ledger-integrity.yml`, `f19-anon-execute.yml`, `f19-api-access.yml`, `f19-file-content.yml`, `f19-findings.yml`, `f19-key-rotation-drill.yml`, `f19-r1-invite-role.yml`, `f19-r2-removed-members.yml`, `f19-r4-gender-space.yml`, `f19-r5-platform-pause.yml`, `f19-r6-exit-grants.yml`, `f19-review.yml`, `f19-safe-path.yml`, `f19-session.yml`, `f20-notifications.yml`, `f20-quiet-hours.yml`, `f20-reminder-currency.yml`, `f20-space-plan.yml`, `f20-three-spaces.yml`, `f21-incident-plan.yml`, `g03-rapid-taps.yml`, `rules-shown.yml` (the rules version kept is the one Welcome showed, through the real API on a local stack) |
