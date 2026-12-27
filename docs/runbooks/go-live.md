# Going live on production (steps on 19 Dec, beta from 20 Dec, launch 1 Jan)

Production Supabase project: `hnrqxljywcecfucvtyrh`. Staging (`ymyijyrbcnudogecvacd`) is the reference.

**Who runs what.** Muheez (or the Reviewer, with his approval) runs every step below from GitHub Actions on `main`. The builder never runs anything against production. Each workflow runs in the **production** GitHub Environment, which asks Muheez to approve the run. Steps go one at a time, with a **check** run between them.

Every step can be run twice safely.

**When a step fails (LOG-PRIVACY, 23 Dec).** Run logs are public, and a database error can quote a member's row, so the log shows only the error's code and place, such as `Database error 23514 at move-steps.sql:6`. The full error is printed below it, encrypted: the Reviewer opens it with the key for `ops/oneoff-recipient.pem`. `buddies` always works this way, because its list is names. New database commands in Go live, Move me, the migration dry run and Database migrations go through `scripts/go-live/private-log.sh`; `scripts/ci/private-log.test.sh` fails without it.

## 19 Dec: what's left, in this order

Steps 1–6 of the full order below ran on **15 Dec** (Reviewer's note on #27, 15 Dec 20:45 and 21:00 Lagos). Since then, 18 migrations, SESS-01's auth settings, changed Qur'an and notify Workers and the new watchdog have merged, so some of those steps run again. Rehearsed on 17 Dec on staging and throwaway databases (#27, Builder (Claude 3), 20:20 Lagos). Times are from the 15 Dec runs; each run also waits for Muheez's approval.

**NEEDS MUHEEZ on the day**
- Approve each run in the production environment.
- `OLD_APP_DB_URL` in the **production** environment: it was missing on 17 Dec, and Muheez is adding it. `move` stops with an error without it, and nothing moves.
- The cutover date for `move`.
- His yes to the looks switch (step 6 below).
- His phones for notifications (step 8), and UptimeRobot, including the watchdog keyword monitor (step 9).
- The branch protection ruleset on `main` (step 11).
- The Qur'an Worker's fast sign-in check (G-15d) works only if production signs tokens with an asymmetric key: a look in the Supabase dashboard. Otherwise it takes the slower path; nothing fails.
- Any message to the members.

**No migration merges between step 2 and the move (step 7).** Production doesn't follow `main`, so a migration merged later means step 2 again before the move.

1. **T+0, check** (about 1 min). Expect: the migrations merged since 15 Dec not yet applied (18 on 17 Dec), `wmt_space` 1, `wmt_settings` 1, owners 1, sign-in health OK, Workers `files`, `quran`, `registration` and `notify`.
2. **T+5, Database migrations → production** (about 3 min). On 17 Dec the 18 applied in 3 s to a local copy of production's 15 Dec state, and `check` and `owner` ran cleanly after. MG-02b (profiles for older accounts) is among them, so it is on before the move. **The nightly clean-up now deletes (AUD2-07b, Muheez approved 18 Dec): job logs (`private.job_runs` receipts) and pg_cron run history older than 30 days are deleted** each night (A-06 prune 04:25 UTC, AUD-08 trim 04:35 UTC). Member data is never touched, and notifications and Paystack webhook payloads stay count-only. Then `check`: 0 to apply.
3. **T+10, Auth email settings → production** (about 1 min), for SESS-01 (no session time limit). `check`'s sign-in health also tests "members stay signed in".
4. **T+12, Backups → `backup`, then `restore-test`, production** (about 4 min). **After step 2**: on 15 Dec the first restore-test failed only because migrations were behind.
5. **T+18, Workers, one Go live step each** (about 1 min each): `quran` (G-15d), `registration`, **`notify` with send off**, then **`watchdog` last**.
   - **notify before watchdog.** Production's notify still runs 15 Dec code, which writes no `notify_sender` heartbeat. The watchdog sees notify exists and expects one, so deployed first it emails Muheez a false "late job" within minutes.
   - If #478 merges before the 19th (only if its drill is in by Friday 18:00), deploy `notify` after it.
6. **T+25, one app build.**
   - The production VAPID pair is already set (`VAPID_PUBLIC_KEY` variable, `VAPID_PRIVATE_KEY` secret; checked 17 Dec). It must be there **before** this build: the app takes `VITE_VAPID_PUBLIC_KEY` at build time.
   - Set `LIVE_WORKERS` to `quran,registration,notify`.
   - Merge the looks switch PR ([#522](https://github.com/muheezokunade/wmt-v2/pull/522)) on Muheez's yes. That merge is the main build that carries all three. **If it isn't a yes,** leave #522 open and re-run the newest **Deploy to Cloudflare Pages** run on `main` instead, so the other two still go out. Members then see Plain, as now.
   - Wait for **Deploy to Cloudflare Pages** on `main` to go green. Its "Which build this is" step says `Looks: true`.
   - In a private window, open the production app's sign-in page: Dawn by day, Dusk by night. The public website looks as it did.
   - Signed in on a phone, Settings → Look says **Auto**. Pick **Plain**, close the app, open it again: it's still Plain. Then pick Auto again.
   - **What members get:** Auto until they choose, so Dawn from Fajr and Dusk from Maghrib, by the city in their profile. Without a city it's 06:00 and 18:30. The choice is kept on each phone, so a new phone starts in Auto. Turning the looks off: "If something goes wrong", below.
7. **T+35, `move`** Falah, Himmah, Sabr with the cutover date (about 2 min). The 17 Dec dry run on `main`, run as Go live's move ([50133355081](https://github.com/muheezokunade/wmt-v2/actions/runs/50133355081)): members 29 = 29, coins 4,383 = 4,383, belts changed 0, check-ins unexplained 0 (71 left out with a reason), streaks 29 = 29, "MG-02 gate: every gated check matches".
   - **Then an admin makes 10 buddy pairs by hand** in Falah, Himmah and Sabr: 9 where the old app had no gender for one of the two, and 1 with different genders.
   - Also on the 17 Dec list: **1 active buddy pair leaves the three families** (its other member isn't moved yet), and **2 support pairs across families aren't made**.
   - Then the five-member spot check (launch gate 4).
8. **T+60, notifications.** Muheez turns them on in Settings on his phones, then Go live `notify` with *send* ticked, then **Send a test** on each phone.
9. **T+70, uptime.** The Workers' `/health` paths go into UptimeRobot. Then the **watchdog keyword monitor** (AUD2-02), the alarm that doesn't depend on Sentry, as in docs/runbooks/uptime.md ("Independent watchdog alarm"): **New monitor → Keyword**, named **WMT production watchdog**, the production watchdog's `/` address, GET every **5 minutes**, **alert when the keyword is absent**, keyword exactly `"state":"ok"` (with the double quotes), alerts to Muheez's verified email. Send the contact test, and check the first poll shows **Up**. A late or failing job turns the page to HTTP 500 without that keyword, so the monitor emails him.
10. **T+75, Production readiness (read-only)** (about 3 min). Actions → **Production readiness (read-only)** → Run workflow on `main`, then approve it. It changes nothing (AUD2-10). Its summary is one table: every production secret and variable it needs (names only, `BACKUPS_PRODUCTION_ENABLED` = true), each Worker's health and the watchdog's status page (200), the newest production backup (under 26 hours), migrations (a dry run: 0 to apply) and the sign-in settings. Attach the run's link to the Saturday audit.
    - **Expected to fail until 1 Jan** (payments go live at the launch, below), and only these:
      - `Secret PAYSTACK_SECRET_KEY` and `Secret PAYSTACK_WEBHOOK_SECRET`: "missing" until the live keys go in.
      - `Paystack key`: ❌ while there's no key, or ⚠️ "a TEST key" if a test key is there.
      - `Worker payments`: its `/v1/health` fails until Go live `payments`.
    - **Any other ❌ is real:** stop and fix it before the beta families move, or tell the Reviewer on #27.
    - A ⚠️ on `LIVE_WORKERS` (empty) is for you to judge: it should list the Workers the app uses after step 5.
11. **T+80, branch protection on `main`** (Muheez, about 2 minutes; free while the repo is public). GitHub → Settings → **Rules → Rulesets → New branch ruleset**, named **main**, target the default branch, enforcement **Active**:
    - **Require a pull request before merging.**
    - **Require status checks to pass**, adding exactly **"Type check, lint, test, build"** and **"Database gate"**. The Database gate runs on every pull request and passes at once when nothing in `supabase/**` or `scripts/races/**` changed, so a docs-only PR never waits on it.
    - **Block force pushes.**

    Then a red test stops a merge. If the repo later goes private on GitHub Free, rulesets stop applying: CI-PRIVATE (Claude 4) adds a scheduled check in their place.

## Before you start: what Muheez supplies (production environment)

| Name | Kind | Used by | Notes |
| --- | --- | --- | --- |
| `SUPABASE_DB_PASSWORD` | secret | migrations, check, owner | Already set (Database migrations uses it). |
| `QF_PRODUCTION_CLIENT_ID`, `QF_PRODUCTION_CLIENT_SECRET` | secrets | quran | ✅ **Done (12 Dec).** Quran Foundation's production client for the "We Move Tomorrow" server app. Separate names, so the pre-live client can never stand in. |
| `VAPID_PUBLIC_KEY` (variable), `VAPID_PRIVATE_KEY` (secret) | | notify, app build | ✅ **Done** (checked 17 Dec). A pair of its own for production, made with `node scripts/vapid-keys.mjs` in your browser, as for staging. |
| `PAYSTACK_SECRET_KEY`, `PAYSTACK_WEBHOOK_SECRET` | secrets | payments | The **live** keys (B-15 is done: Paystack is Live, 12 Dec). Payments aren't in the beta (C-07). |
| `OLD_APP_DB_URL` | secret | move | **Missing on 17 Dec; Muheez adding it.** The old app's **read-only** role, the same value as in the staging environment (the dry run uses it). |
| Required reviewers on the **production** environment | setting | every step | Settings → Environments → production → Required reviewers: Muheez. |

### Quran Foundation production client (done)

The "We Move Tomorrow" server app in the QF Developer Console has a production client (status Ready). Its production permissions are all granted:
- `content.quran.read`
- `content.translations.read`
- `content.tafsirs.read`
- `content.audio.read`
- `content.metadata.read`

The Worker asks for exactly these by default, so leave `QF_CONTENT_SCOPE` unset in production. Nothing needs requesting.

If Go live → `quran` fails, the error names the step and status, for example `oauth:401:invalid_client`, and never a secret. QF help: developers@quran.com.

## The beta: the full order (steps 1–6 done 15 Dec; for 19 Dec see above)

1. **Check.** Actions → **Go live (production)** → Run workflow → step `check`. It changes nothing. Expect:
   - every migration not yet applied;
   - no WMT Space;
   - sign-in health FAIL until step 3;
   - only `wmt-files-production` among the Workers.
2. **Migrations.** Actions → **Database migrations** → Run workflow → target `production`. This also seeds the WMT Space and its settings (F-10; migration `20261201170000_wmt_space.sql` and the settings migrations).
   - Then `check`: migrations not yet applied 0, `wmt_space` 1, `wmt_settings` 1, owners 0.
3. **Sign-in emails.** Actions → **Auth email settings** → Run workflow → target `production`. This sets:
   - the sign-in code template;
   - OTP length 8 (A-07), expiry 600 s;
   - 100 emails an hour.
   It re-reads the settings and fails if anything still differs.
   - Then `check`: sign-in health OK. Google is already on (12 Dec).
4. **Supabase Pro, then backups on.** Muheez upgrades the production project to Pro before the beta (DEC-01, Dec-56), before any member data arrives in step 7.
   - Then set the repository variable `BACKUPS_PRODUCTION_ENABLED` to `true`, and run Actions → **Backups** → `backup`, `production` once, and `restore-test`, `production` (docs/runbooks/backups.md). Both must pass before any member's data is on production.
5. **Workers.** The files Worker already deploys to production on every push to main, with its health check. Then Go live:
   - **`quran`**: needs the QF production client;
   - **`registration`**;
   - **`notify`**, with *send* **off** first (it deploys dry);
   - **`watchdog`**, last: it checks the jobs of the Workers that are there. Within 15 minutes, Sentry → `wmt-v2-workers` should have no new "WMT watchdog" issue (docs/runbooks/uptime.md).

   Then set the repository variable **`LIVE_WORKERS`** to `quran,registration,notify`. The next main build (any merge) points the app and the website at them. Payments aren't in the beta. Add `payments` to `LIVE_WORKERS` only after the `payments` step and the Paystack webhook are set.
   - Then `check`: the Workers listed.
6. **Owner.** Muheez signs in on production and gives his name on the welcome screen. Go live → step `owner`, first name `Muheez`. It stops unless exactly one profile has that first name. The run summary shows that account's **email domain only** (for example `gmail.com`) and when it was created, so Muheez can confirm it picked his account.
7. **The beta families.** Go live → **`move`**, families `Falah, Himmah, Sabr`, cutover date (docs/runbooks/migration-switch.md, "The beta"). It needs `OLD_APP_DB_URL` in the production environment. The dry run is Actions → Migration dry run → families `Falah, Himmah, Sabr`; the 12 Dec run was clean.
   - **Then an admin pairs the unpaired members in Falah, Himmah and Sabr** (Dec-57). Buddies stay one-to-one. In Admin → Members, each family lists its unpaired members first, with Brother/Sister. The 17 Dec dry run had 10 such pairs: 9 where the old app had no gender for one of the two, and 1 with different genders. The move isn't re-run for pairs.
8. **Notifications.** Muheez turns notifications on in Settings on his phones. Then Go live → `notify` with *send* **ticked**. Anything queued more than 3 hours before it can be sent expires instead (#36), so nothing old fires. Check it at once: Settings → Notifications → **Send a test** on each phone (D-08). It says how many devices took it, and the lock reminder should arrive within seconds.
9. **Uptime.** The Go live summary lists the production Workers; their `/health` paths go into UptimeRobot (#27, F-08). Don't paste a Worker address on #27: the workers.dev name contains part of a private address.

## The launch (1 Jan)

> **Changed again, 24 Dec (Muheez; Reviewer, #830):** sign-ups open on **Saturday 26 December, about 07:30** (`night-order-friday.md`, Saturday morning), and `wemovetomorrow.com` becomes the new pages on **Sunday 27 December, about 12:00** (`main-address.md`). The families have all moved (24 and 25 December). The note below is how it was planned before.
>
> **Changed by Muheez, 22 Dec.** Sign-up in the new app opens on **30 December**, during the Goal-Setting Night or a little before, with the sign-up switch. The old app and its sign-up stay open until then. Everyone still on the old app with a running membership moves on the **night of 29 December** (`migration-switch.md`), with his final yes that day. The payment steps below keep their order, and still wait for the ₦5,000 test.

- Payments: the live keys into the production environment → Go live `payments` → set the Paystack webhook → add `payments` to `LIVE_WORKERS` → Go live `watchdog` again, so the payments jobs are checked.
- Everyone else: docs/runbooks/migration-switch.md, all families.

## Opening sign-ups (JOIN-SWITCH): Saturday 26 December, about 07:30

Sign-ups open on Saturday 26 December at about 07:30 (Muheez, 24 Dec; the steps and checks are in `night-order-friday.md`, Saturday morning). **Opening them on production needs Muheez's explicit yes.** The switch is a live setting (`space_settings.open_seasons`): no merge, no build, no Worker deploy. The Join page, "Join WMT" buttons and Invite a friend read it, and the database refuses a sign-up while it's closed.

- **To open, about 10 seconds:** Muheez signs in, **Admin → Open or close sign-ups** → **Open sign-ups** → confirm. It needs the second sign-in step, so do that before the event starts. A Join page someone is waiting on opens by itself within 20 seconds; other pages on the next visit.
- **If he can't, about 2 minutes:** Go live (production) → step `oneoff`, script `sign-ups-open.sql`.
- **To close:** the same page, or `sign-ups-close.sql`. Places already saved are kept.
- **Before launch:** production has 2027 open from the day it was set up. Close it straight after the release that brings this page.
- **Not affected:** sign-in, admin invites, event pages and their free registration, and the old app's own sign-up at wemovetomorrow.com/2027, which has its own database.
- After launch, delete the two scripts.

## WhatsApp numbers for admins (WHATSAPP-NUMBERS, 27 Dec)

Admins see a member's number under **Admin → Members → the member → Show WhatsApp number**: the number the member confirmed for reminders, else the one they gave on the Join form (matched by their account's email), else the one moved from the old app. A Join-form or moved number is **never** a yes to WhatsApp reminders: nothing that sends reads them. The admin limit (20 a day; none for the owner) and the log line for each look are as before.

- **Bring the old app's numbers over** (after `20270222897500` is on production): Go live (production) → step `numbers`, apply off. It reads only the person and the number from the old app (its WhatsApp number, then its onboarding phone, then its profile phone), turns 080… into +234…, and prints counts only: moved people, found, loaded, kept, no number, couldn't be read, in the file but never moved. If the counts look right, run it again with **apply** on. A number already there is never replaced, so running it twice changes nothing. The file is deleted when the step ends.
- **To undo:** `docs/runbooks/undo-whatsapp-numbers.sql` (as a one-off). It deletes the moved numbers; the Join form's stay where they were.

## If something goes wrong

- A Worker step failed: nothing else changed. Read the run's error (it never prints a key), fix the secret it names, and run the step again.
- A bad Worker version is live: take its name out of `LIVE_WORKERS` (the next build stops using it). Then revert the change through a pull request and run the step again from `main`. Go live runs only from `main`.
- **The looks need to go off:** set the repository variable `LOOKS_OFF` to `true`, then open the newest **Deploy to Cloudflare Pages** run on `main` and choose **Re-run all jobs**. Everyone sees Plain once the app updates itself, which it checks for every minute while it's open. What members picked is kept. To turn them back on, delete the variable and re-run again.
- **Medals on in production (SHOW-REWARDS):** set the repository variable `MEDALS_ON` to `true`, then re-run the newest **Deploy to Cloudflare Pages** run on `main`. To turn them off again, delete the variable and re-run. Certificates, and what's still to earn, show either way.
- Migrations: they only go forward. A fix is a new migration through a pull request, then step 2 again.
