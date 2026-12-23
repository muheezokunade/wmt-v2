# Release night: the order (Thursday 24 December)

One version, `c4-launch` merged into `main`: its database updates, then the app, then three Workers. Times are Lagos. **The Reviewer runs every step from GitHub Actions on `main`.** GitHub doesn't stop to ask Muheez before a production run starts, so his yes comes first: for 24 December's updates he has already given it (Reviewer, 23 Dec). Anything outside this order still needs his own yes. Builders don't push to `main` or open a PR from 22:30 until the Reviewer posts "live" on #27.

Every step can be run twice safely. After each one comes its check, and nothing goes on until the check passes.

## Before the night

| When | What | Who |
| --- | --- | --- |
| 23 Dec, 16:12 | Frozen: `c4-launch` `897acfbd`. From then only a Blocker or a Major gets in, by the Reviewer's decision | Claude 4, Reviewer |
| 24 Dec, by 18:00 | `c4-launch` merged into `main` (one squashed PR). A daytime merge is built but held for the night (RELEASE-SAFETY), so members see nothing yet | Reviewer |
| By 21:30, 24 Dec | **The practice run on the frozen commit** (Update rehearsal → `production`, updates = the full 40-character commit, night `2026-12-24 23:15+01`): every update applied, no job failing on the first night, no flood of notices. Only one production dump at a time, so nobody else starts one | Reviewer |
| 21:30 | Go or no go | Reviewer, with Muheez's yes |
| 22:30 | **Backup:** Backups → `backup`, `production`. Green, and its summary shows tonight's time | Reviewer |
| 22:45 | **Go live → `check`.** Expect: the database updates still to apply, the same list as in the practice run (**31**, from `20270222168000` to `20270222550000`, once 23 December's two are on production), sign-in health OK, and the production Workers that exist | Reviewer |

## The night

### 1. Database updates, 23:00 to about 23:05

**After 23:00**, when the 11pm lock has run: **Database migrations → `production`**, from `main`.
- It applies every update in one session, as the practice run did. Each took under 0.04 s there.
- Then it starts **Deploy to Cloudflare Pages** by itself (step 2).

**Check:** the run is green, then **Go live → `check`** says 0 updates to apply.

### 2. The app, about 23:05 to 23:10

**Deploy to Cloudflare Pages** on `main` was started by step 1. Nothing to start by hand.
- The release candidate is smoked first. If that fails, production isn't touched.
- Then production is deployed and smoked. If that fails, it rolls back to last night's version by itself.

**Check:**
- The run is green.
- **Which build this is** shows the frozen commit.
- In a private window, the sign-in page opens.
- Signed in on a phone, Today opens, and so do Settings and the Admin home.
- The last job, **Production Workers after the release**, names the Workers still on older code: `payments` (if it's on production), `watchdog` and `registration`. That's expected; steps 3 to 5 are for them.

The 23:10, 23:40 and 00:10 scheduled runs then find production already on this commit and release nothing.

**23:15:** the first night's jobs run on the new database. The practice run showed none failing.

### 3. Payments Worker (for `285000`), about 23:15

**Only if `check` listed `wmt-payments-production`.** If it isn't on production yet, skip this step: it goes out at the launch, with the live keys (go-live.md, "The launch").

**Go live → `payments`.**
- The change is small: `already_leaving` gets its own message at checkout, from MONEY-AFTER-STOPPING (`285000`).
- The old version works on the new database, and the new one on the old, so the order is safe either way.

**Check:** the step prints the Worker's health with every key set (`key_set`, `paystack_key_set`, `service_key`, `auth_key`), and fails if one is missing.

### 4. Watchdog (for `400000`), about 23:20

**Go live → `watchdog`**, after `payments`, so it checks the payments jobs if that Worker is there.
- New in it: one email to Muheez when 70 or more people were sent a sign-in code in 24 hours (EMAIL-LIMIT, `400000`), out of about 100 emails a day.
- It reads the count that `400000` adds. That's why it goes after the database. On an older database it stays quiet.

**Check:**
- The summary's "Not checked yet" names only what isn't on production (`payments_*` if step 3 was skipped).
- Within 15 minutes, there's no new **WMT watchdog** issue in Sentry → `wmt-v2-workers`.
- UptimeRobot's **WMT production watchdog** monitor stays Up.

### 5. Registration Worker (the limit of 30), about 23:25

**Go live → `registration`.** It raises the production limit from 8 to 30 a minute per address, for mobile networks that put many people behind one address (join-map.md).

**Check:** the step is green, and **Go live → `check`** lists the Worker. An event page in a private window opens (don't register). The Workers' `/health` monitors in UptimeRobot stay Up.

### 6. Last look, about 23:30

- **Production readiness (read-only)** on `main`. It changes nothing.
  - Expected ❌ until the launch: the two Paystack secrets, `Paystack key` and `Worker payments`, while payments aren't live.
  - Any other ❌ is real: see "If a step fails".
- The Reviewer posts **"live"** on #27, with the commit and the time. Builders can push again.

## If a step fails

| Step | What members see | What to do | Who |
| --- | --- | --- | --- |
| Backup or `check` | Nothing | Stop before step 1. Read the error and run it again once. Don't start the updates without a green backup | Reviewer |
| 1. Database updates | Nothing. Last night's app keeps working: it was checked against this whole database (old-app check), so it works with part of it too | **Stop.** Updates that applied stay, and the one that failed is rolled back. The app isn't released: the 23:10 run stops at its database-first check, as it should. The log shows only the error's code and place (LOG-PRIVACY), and the full error is encrypted for the Reviewer. The builder whose update it is (from `c4-launch`'s list) fixes it forward in a new PR. Nothing more that night unless Muheez says so | Reviewer decides; the update's builder fixes |
| 2. The app | Last night's version: the candidate smoke stops it before production, or the production smoke rolls it back by itself | Read which smoke failed. If the summary says the smoke failed after the rollback too, it isn't the build (Pages, DNS or the database): tell Muheez at once. If it looks like a Pages blip, re-run the deploy once. Otherwise hold until Friday. The database stays as it is | Reviewer; Claude 4 looks into the build |
| 3. Payments | If the deploy fails: nothing, the old version stays. If the health check fails after the deploy: checkouts may fail | Health failing after a deploy: Muheez pauses new checkouts with the `payments_checkout` switch (deployment-safety.md), then fix the secret the step names and run it again. Renewals and payments marked by hand carry on | Muheez (the switch and secrets); Reviewer reruns |
| 4. Watchdog | Nothing | The old watchdog keeps running if the deploy failed. A false "late job" email in the first 15 minutes: check the summary's "Not checked yet" list, then run the step again | Reviewer |
| 5. Registration | If the deploy fails: nothing, the old Worker stays with its limit of 8 | Run it again once. If it still fails, leave it until Friday: 8 a minute only matters when many people join from one address, and sign-ups open on 30 December | Reviewer; Claude 5 looks into it |
| 6. Readiness | Depends on the row | An unexpected ❌ goes on #27 with the row's name, never a value | Reviewer |

**Never on the night:** a change by hand in the database, a restore over live data, or a rerun of an update. Updates only go forward: a fix is a new update through a PR, on another night.
