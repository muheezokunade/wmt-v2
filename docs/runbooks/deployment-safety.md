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
2. **Verify before promotion:** build the previous app revision against the new schema on a disposable database; exercise critical read/write paths on synthetic fixtures. Author and Reviewer record both SHAs and evidence. Wired since F-13 part 2: `.github/workflows/f13-old-app-compat.yml` holds main's app (every RPC, argument, table and column it uses) against the PR's schema on a local database, on every PR that touches a migration. A break fails the PR unless it is listed in `docs/engineering/contract-steps.json` (see rules.md, "Database rollout").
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

**Two pushes close together:** the second deploy waits until the first has finished its gate and any rollback; it never cancels it. Only the newest waiting push deploys, and it carries every commit before it. `f13-deploy-queue.yml` shows two quick pushes both finishing.

**Drill:** `.github/workflows/f13-rollback-drill.yml` runs all of this, including a timed rollback, on the throwaway Pages project `wmt-rollback-drill`, never `wmt-v2`. It runs only on a push to the `f-13-rollback-drill` branch.

### Undoing a release by hand (`undo-release.yml`)

For a release that passed its smoke but turns out wrong for people. It puts the earlier app back without a build. **The app only:** the database and the Workers stay as they are.

1. **Before the release:** run "Undo a release (production)" from main with `look`, and keep the live deployment's id.
2. **To undo:** run it with `undo` and that id. It refuses a preview, an unfinished or newer deployment, and the live one. Then it checks production.
3. **Straight after:** revert the change on main, before 23:10 Lagos. Otherwise the nightly release puts it live again.
4. **If the release changed the database or a Worker,** check first that the earlier app works with them, or use that release's own undo page.

People with the app open keep the version they have until they close it and open it again.

## Pausing a capability without a deploy (F-13 feature flags)

`LIVE_WORKERS` decides which production Workers a build talks to, and it changes only with a new production build. To stop a risky capability at once, use the database switches instead. The database enforces them, so no app build or Worker can go round them.

| Key | What it pauses | What members see |
|---|---|---|
| `payments_checkout` | A member starting a checkout or a card update (no Paystack checkout opens). Renewals on a saved card and payments an admin records by hand carry on. | "Payments are paused for a little while. Nothing was charged." |
| `file_uploads` | New uploads (voice notes, reflections, proofs). Existing files still play. | "Uploads are paused for a little while. Your recording is still here." |

- **One Space:** that Space's owner (signed in with a second factor) calls `set_feature_flag(space, key, enabled, reason)`. It writes a `feature_flag.set` row to `audit_log`. The all-Spaces pause always wins (F19-R5): while it is set, every Space is paused whatever its own switch says, and an owner can turn a capability off for their Space but not back on (`platform_paused`). Once the all-Spaces pause ends, each Space's own switch decides again.
- **Every Space:** the service role only, with Muheez's approval for production. For example: `insert into public.platform_flags (key, enabled, reason) values ('payments_checkout', false, 'Paystack incident') on conflict (key) do update set enabled = excluded.enabled, reason = excluded.reason, updated_at = now();`. To turn it back on, set `enabled = true`. Don't delete the row: since AUD2-08 a missing row means **off**, for every switch.
- **Adding a key:** add it to both tables' `check (key in (...))` in a new migration, enforce it in the database (a trigger or the function that starts the work), map `feature_paused` in the Worker and the app, and add a row to this table.

## Release window, database first, and old files kept (RELEASE-SAFETY, 21 Dec 2026)

After four daytime merges broke open sessions on 21 Dec, production releases follow three rules (deploy.yml, migrations.yml):

1. **Nightly release.** A merge to main between 06:00 and 22:59 Lagos is built but held. The 23:10 Lagos schedule (just after the 11pm lock) releases main; because GitHub can drop a scheduled run (it dropped 21 Dec's), it tries again at 23:40 and 00:10, and a later try that finds production already serving main's commit releases nothing. If none of the three ran, start *Deploy to Cloudflare Pages* by hand. If Cloudflare doesn't give the Workers' address after five tries, the release stops and what's live stays live: a build without it has no payments, Qur'an reader or uploads. Put **URGENT** in the PR title to release at once. A manual run of *Deploy to Cloudflare Pages* also releases at once.
2. **Database first.** Before releasing, the deploy compares production's migrations with the commit (`supabase db push --dry-run`). If production lacks any, the run fails (AP-06 reports it) and nothing is released. Apply them with *Database migrations*, target production (Muheez's yes). That run then starts the app release itself.
3. **Old files kept.** `scripts/build/carry-assets.mjs` copies the live version's `/assets` files into each production deploy, and keeps carried files for 7 days, so a member with an older version open can still open every screen. `/asset-manifest.json` records what each deploy carried.

## Workers go out with the release (WORKERS-WINDOW, 22 Dec 2026)

A merge that touched `workers/` used to put the files Worker on production at once, at any hour.

1. **A merge deploys Workers to staging only.** Production is never reached by a push to `workers.yml`.
2. **The files Worker follows the app.** When `deploy.yml` has released the app and its smoke has passed, its last job compares each production Worker's code with the released commit (`scripts/ci/workers-changed.mjs`). If the files Worker's code changed, it starts `workers.yml` for production at that same commit. The release window, green CI and database-first rules therefore hold for the Worker too, and a release that fails or rolls back leaves the Worker alone.
3. **The other Workers** (`quran`, `registration`, `payments`, `notify`, `watchdog`) are still deployed by hand with *Go live (production)*. The same job names each one that runs older code, as a warning and in the run's summary, with the step to run. The coach is named the same way, but it's started with *Workers*, from `main`: target `production`, only `coach`.
4. **For a few minutes the new app runs with the previous files Worker,** so a change to both must work in either order: add the new endpoint in one release and use it in the next.

Each production deploy is stamped `commit <sha>` (`wrangler deploy --message`). A Worker deployed before 22 Dec, or whose secrets were last changed in the Cloudflare dashboard, carries no stamp: the summary says it can't tell, and the files Worker is released once more, which does no harm. To deploy it by hand, run *Workers* with target `production`.
