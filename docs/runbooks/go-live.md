# Going live on production (beta 20 Dec, launch 1 Jan)

Production Supabase project: `hnrqxljywcecfucvtyrh`. Staging (`ymyijyrbcnudogecvacd`) is the reference.

**Who runs what.** Muheez (or the Reviewer, with his approval) runs every step below from GitHub Actions on `main`. The builder never runs anything against production. Each workflow runs in the **production** GitHub Environment, which asks Muheez to approve the run. Steps go one at a time, with a **check** run between them.

Every step can be run twice safely.

## Before you start: what Muheez supplies (production environment)

| Name | Kind | Used by | Notes |
| --- | --- | --- | --- |
| `SUPABASE_DB_PASSWORD` | secret | migrations, check, owner | Already set (Database migrations uses it). |
| `QF_PRODUCTION_CLIENT_ID`, `QF_PRODUCTION_CLIENT_SECRET` | secrets | quran | **Beta blocker:** without them, production members see only Al-Fatihah and Al-Baqarah. See below. Separate names, so the pre-live client can never stand in. |
| `VAPID_PUBLIC_KEY` (variable), `VAPID_PRIVATE_KEY` (secret) | | notify, app build | A pair of its own for production, made with `node scripts/vapid-keys.mjs` in your browser, as for staging. |
| `PAYSTACK_SECRET_KEY`, `PAYSTACK_WEBHOOK_SECRET` | secrets | payments | The **live** keys (B-15 is done: Paystack is Live, 12 Dec). Payments aren't in the beta (C-07). |
| Required reviewers on the **production** environment | setting | every step | Settings → Environments → production → Required reviewers: Muheez. |

### Quran Foundation production client (do this first)

From Quran Foundation's API docs (api-docs.quran.foundation, Quickstart and Client setup, read 12 Dec):

1. Sign in at **dev-console.quran.foundation** → **Projects** → open the app that already gives staging its pre-live client, or **New project**. The type must be **Backend/server app**: only that type gets a client secret.
2. The console issues **pre-live and production** credentials for the same app. The default production Content read access (all 114 surahs) is granted **immediately, with no review**. Only extra scopes (Search, User APIs and so on) are reviewed, within 24 hours, and the reader doesn't need them.
3. Copy the **production** client ID and secret (the secret is shown once) into the production environment as `QF_PRODUCTION_CLIENT_ID` and `QF_PRODUCTION_CLIENT_SECRET`.
4. Set the production **variable** `QF_CONTENT_SCOPE` to the scopes the console lists for the production client. New server apps get granular scopes such as `content.quran.read`; asking for plain `content` then fails with `invalid_scope`. Include the tafsir scope too, as on staging.
5. Go live → `quran`. If it fails, the error names the step and status, for example `oauth:400:invalid_scope`, and never a secret. QF help: developers@quran.com.

## The beta (20 Dec): in this order

1. **Check.** Actions → **Go live (production)** → Run workflow → step `check`. It changes nothing. Expect:
   - every migration not yet applied;
   - no WMT Space;
   - sign-in health FAIL until step 3;
   - only `wmt-files-production` among the Workers.
2. **Migrations.** Actions → **Database migrations** → Run workflow → target `production`. This also seeds the WMT Space and its settings (F-10; migration `20261201170000_wmt_space.sql` and the settings migrations).
   - Then `check`: migrations not yet applied 0, `wmt_space` 1, `wmt_settings` 1, owners 0.
3. **Sign-in emails.** Actions → **Auth email settings** → Run workflow → target `production`. This sets:
   - the 6-digit code template;
   - OTP length 6, expiry 600 s;
   - 100 emails an hour.
   It re-reads the settings and fails if anything still differs.
   - Then `check`: sign-in health OK. Google is already on (12 Dec).
4. **Supabase Pro, then backups on.** Muheez upgrades the production project to Pro before 20 Dec (DEC-01, Dec-56), before any member data arrives in step 7.
   - Then set the repository variable `BACKUPS_PRODUCTION_ENABLED` to `true`, and run Actions → **Backups** → `backup`, `production` once, and `restore-test`, `production` (docs/runbooks/backups.md). Both must pass before any member's data is on production.
5. **Workers.** The files Worker already deploys to production on every push to main, with its health check. Then Go live:
   - **`quran`**: needs the QF production client;
   - **`registration`**;
   - **`notify`**, with *send* **off** first (it deploys dry).

   Then set the repository variable **`LIVE_WORKERS`** to `quran,registration`. The next main build (any merge) points the app and the website at them. Payments aren't in the beta. Add `payments` to `LIVE_WORKERS` only after the `payments` step and the Paystack webhook are set.
   - Then `check`: the Workers listed.
6. **Owner.** Muheez signs in on production and gives his name on the welcome screen. Go live → step `owner`, first name `Muheez`. It stops unless exactly one profile has that first name. The run summary shows that account's **email domain only** (for example `gmail.com`) and when it was created, so Muheez can confirm it picked his account.
7. **The beta families.** Move Falah, Himmah and Sabr with docs/runbooks/migration-switch.md, for those families only. The dry run is Actions → Migration dry run → families `Falah, Himmah, Sabr`; the 12 Dec run was clean.
   - **Then an admin pairs the unpaired members in Falah, Himmah and Sabr** (Dec-57). Buddies stay one-to-one. In Admin → Members, each family lists its unpaired members first, with Brother/Sister. The 12 Dec dry run had 9 such pairs: the old app had no gender for one of the two. The move isn't re-run for pairs.
8. **Notifications.** Muheez turns notifications on in Settings on his phones. Then Go live → `notify` with *send* **ticked**. Anything queued more than 3 hours before it can be sent expires instead (#36), so nothing old fires.
9. **Uptime.** The Go live summary lists the production Workers; their `/health` paths go into UptimeRobot (#27, F-08). Don't paste a Worker address on #27: the workers.dev name contains part of a private address.

## The launch (1 Jan)

- Payments: the live keys into the production environment → Go live `payments` → set the Paystack webhook → add `payments` to `LIVE_WORKERS`.
- Everyone else: docs/runbooks/migration-switch.md, all families.

## If something goes wrong

- A Worker step failed: nothing else changed. Read the run's error (it never prints a key), fix the secret it names, and run the step again.
- A bad Worker version is live: take its name out of `LIVE_WORKERS` (the next build stops using it). Then revert the change through a pull request and run the step again from `main`. Go live runs only from `main`.
- Migrations: they only go forward. A fix is a new migration through a pull request, then step 2 again.
