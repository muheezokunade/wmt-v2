# Release night: the order (Thursday 24 December)

One version, `c4-launch` merged into `main` after the go: its database updates, then the app, then three Workers. Times are Lagos. **The Reviewer runs every step from GitHub Actions on `main`.** GitHub doesn't stop to ask Muheez before a production run starts, so his yes comes first: for 24 December's updates he has already given it (Reviewer, 23 Dec). Anything outside this order still needs his own yes. Builders don't push to `main` or open a PR from the merge (about 21:30) until the Reviewer posts "live" on #830.

Every step can be run twice safely, but run step 1 again only as "If a step fails" says. After each one comes its check, and nothing goes on until the check passes.

**Muheez is needed from 23:10 to about 23:45,** for the checks that use his own sign-ins: the app on a phone, Sentry and UptimeRobot. Agree it with him in the day.

## Before the night

| When | What | Who |
| --- | --- | --- |
| 24 Dec, 02:05 | Frozen: `c4-launch` `d6af0edc`. From then only a Blocker or a Major gets in, by the Reviewer's decision, and then the practice run and the full tests are done again on the new head | Claude 4, Reviewer |
| In the day | **The practice run on the frozen commit** (Update rehearsal → `production`, updates = the full 40-character commit, night `2026-12-24 23:15+01`): every update applied, no job failing on the first night, no flood of notices. **Write down how many updates it applied, and the first one:** the checks below compare with them. Only one production dump at a time, so nobody else starts one | Reviewer |
| In the day | The full tests on the frozen commit. Every red one is explained on #830 | Claude 4, Reviewer |
| In the day | **Production readiness (read-only)** once, and keep its list, so a ❌ tonight can be told from an old one | Reviewer |
| 21:30 | **Go or no go** | Reviewer, with Muheez's yes |
| After the go | `c4-launch` merged into `main` (one squashed PR, no URGENT in its title). It's built but held for the night (RELEASE-SAFETY), so members see nothing yet. Post the merge commit on #830. **From here until step 1 has run, no urgent fix can go out:** `main` has updates production lacks, so every release stops at the database-first check | Reviewer |
| By 22:30 | **`main` is green:** "Type check, lint, test, build" passed on the merge commit (about 4 minutes). The app isn't released without it | Reviewer |
| 22:30 | **Backup:** Backups → `backup`, `production`. Green, and its summary shows tonight's time | Reviewer |
| 22:45 | **Go live → `check`.** Expect: the number of updates still to apply is the number in the practice run, and the first one is the same (it prints the first five only); sign-in health OK; `wmt-payments-production`, `wmt-watchdog-production` and `wmt-registration-production` in the list of Workers | Reviewer |
| Just before 23:00 | **Can't be skipped.** Nothing is running or waiting in Actions for **Backups** or **Update rehearsal** on production. A backup holds every table until it ends. The updates wait behind it without stopping, and members' taps wait behind the updates and are refused after 8 seconds (tried by Claude 8, 24 Dec). (The scheduled 21:30 backup really starts hours late: between 00:15 and 03:16 on the last five nights) | Reviewer |

## The night

### 1. Database updates, 23:00 to about 23:05

**After 23:00**, when the 11pm lock has run: **Database migrations → `production`**, from `main`.
- It runs the whole database test suite first, about 4 minutes. Production isn't touched until about 23:04, so quiet at first is normal.
- Then it applies every update in one session, as the practice run did. Each took under 0.04 s there.
- **Watch it while it applies.** Look at Backups once more when the tests end, about 23:04: a late scheduled backup can start in those 4 minutes. **If one update sits for more than 10 seconds, look for a running backup and cancel the backup, not the updates.** They then go in by themselves.
- Then it starts **Deploy to Cloudflare Pages** by itself (step 2).

**Check:** the run is green, then **Go live → `check`** says 0 updates to apply.

### 2. The app, about 23:05 to 23:10

**Deploy to Cloudflare Pages** on `main` was started by step 1. Nothing to start by hand.
- The release candidate is smoked first. If that fails, production isn't touched.
- Then production is deployed and smoked. If that fails, it rolls back to last night's version by itself.

**Check:**
- The run is green.
- The run's own page shows the merge commit posted on #830. (It isn't the frozen commit: a squashed merge makes a new one.)
- In a private window, the sign-in page opens.
- Muheez, signed in on a phone: Today opens, and so do Settings and the Admin home.
- The last job, **Production Workers after the release**, names `payments`, `watchdog` and `registration`. That's expected; steps 3 to 5 are for them. It also names `notify` and `quran`, only because they carry no stamp to compare: their code hasn't changed, so there's nothing to do. The files Worker hasn't changed either.

The scheduled runs (23:10, 23:40 and 00:10, though GitHub has started them as late as 04:17) then find production already on this commit and release nothing. **After a rollback they release it again:** see "If a step fails".

**23:15:** the first night's jobs run on the new database. The practice run showed none failing. Step 6 checks it, in the row "Watchdog status page".

### 3. Payments Worker (for `285000`), about 23:15

**Go live → `payments`.** Don't skip it: payments have been on production since 19 December, and the live app uses them.
- The change is small: `already_leaving` gets its own message at checkout, from MONEY-AFTER-STOPPING (`285000`).
- The old version works on the new database, and the new one on the old, so the order is safe either way.

**Check:** the step prints the Worker's health with every key set (`key_set`, `paystack_key_set`, `service_key`, `auth_key`), and fails if one is missing.

### 4. Watchdog (for `400000`), about 23:20

**Go live → `watchdog`**, after `payments`, so it checks the payments jobs too.
- New in it: one email to Muheez when 70 or more people were sent a sign-in code in 24 hours (EMAIL-LIMIT, `400000`), out of about 100 emails a day.
- It reads the count that `400000` adds. That's why it goes after the database. On an older database it stays quiet.

**Check:**
- The run says "Not checked yet: nothing left out".
- Muheez: within 15 minutes, there's no new **WMT watchdog** issue in Sentry → `wmt-v2-workers`.
- Muheez: UptimeRobot's **WMT production watchdog** monitor stays Up.

### 5. Registration Worker (the limit of 30), about 23:25

**Go live → `registration`.** It raises the production limit from 8 to 30 a minute per address, for mobile networks that put many people behind one address (`docs/launch/join-map.md`).

**Check:** the step is green, and its log shows `REGISTRATION_LIMIT (30 requests/60s)`. An event page in a private window opens (don't register). The Workers' `/health` monitors in UptimeRobot stay Up.

### 6. Last look, about 23:30

- **Production readiness (read-only)** on `main`. It changes nothing.
  - Compare it with the day's list. Payments are live, so a ❌ on a Paystack row or on `Worker payments` is real.
  - "Watchdog status page" ✅ means every scheduled job is on time, the first night's included.
  - Any ❌ that wasn't in the day's list: see "If a step fails".
- The Reviewer posts **"live"** on #830, with the commit and the time. Builders can push again.

### 7. The longer plans go on, after "live" (Muheez, 24 Dec)

**Go live → `oneoff`, script `long-plans-on.sql`.** It turns on the 3, 6 and 12-month plans and charges nobody.
- **First, as before every `oneoff`, `move` or `returning` on production:** nothing running or waiting in Actions for **Backups** or **Account deletion**. A backup takes about 4 minutes: wait for it to end, don't cancel it.
- It stops, and changes nothing, unless tonight's version is live and the prices are ₦5,000, ₦13,500, ₦26,000 and ₦50,000.
- Someone paid up to 31 December chooses tonight and pays from Friday. Someone with no membership yet, or on their free days, can choose and pay at once. Someone blocked for a late fee pays ₦5,000 first.

**Check:** it prints `longer_plans_on` as `t` and 3 plans offered beyond the monthly one. To turn them off: `long-plans-off.sql`. Whatever anyone has paid for stays paid.

### 8. Barakah and Ihsan move, after midnight (Muheez, 24 Dec)

Only when step 6 is done and nothing in it is a new ❌. If tonight's version isn't live, this doesn't run.

1. **A fresh backup:** Backups → `backup`, `production`. Wait for green: the 22:30 one is from before the updates.
2. **Wait until it's past 00:00.** One person of these families came over at 00:23 on the 24th, and only `moved_before` = the 25th leaves them as they are. Started before midnight, the last comparison counts nobody and still says ok.
3. **Just before it, can't be skipped: nothing running or waiting in Actions for Backups or Account deletion,** other than step 1's backup, which is green. Production has a scheduled backup at 21:30 that starts hours late (between 00:15 and 03:16 on the last five nights; 01:35 on the 24th), and another at 03:30. The move's first step (`load-export.sql`) empties the `migration.old_*` tables, which waits until a running backup ends. A backup takes about 4 minutes: wait for it, don't cancel it.
4. **Go live → `move`:**

   | Box | Value |
   | --- | --- |
   | families | `Barakah, Ihsan` |
   | again | not ticked |
   | cutover | `2026-12-25` |
   | moved_before | `2026-12-25` |
   | running_on | empty |

   - **If it says some "have moved already", nothing has changed yet. Don't tick "again" to get past it:** that copies the old app's streak over theirs (tried: 21 days became 0). Look at moved_before instead.
   - "Again" is only for finishing a run that stopped halfway, with `moved_before` still filled in.
   - No email goes to anyone. The ten on 23 December took just over a minute. **All of it finished before 04:15:** the account deletion job (**Account deletion**, `accounts.yml`, `account-deletion.md`) is scheduled for 04:30, and GitHub can start it hours later. Don't start a move while it's running.
5. **Check:** green, `members_moved` is **19**, and the last table, "MG-02 checks", says ok on every row, with **19** on its first row. A row of zeros means it compared nobody. If anything differs, nobody is told and we fix forward.
6. **The few with a membership and no family, only if Muheez says yes to them tonight.** Straight after, before anyone is told, and after the same check of Backups and Account deletion: the same step with families **empty**, cutover `2026-12-25`, moved_before `2026-12-25`, running_on `2026-12-24`, again not ticked.
   - It goes over the two families once more and changes nothing for them, as long as nobody has used the app in between (tried, 24 Dec). So it runs now or not tonight.
   - It also brings over anything paid in the old app since each member moved: their fee date moves on by the month they paid for.
   - **Check:** the first row of "MG-02 checks" is 19 plus the new ones, and every row says ok.
7. **Friday counts for everyone who moved** (Muheez, 24 Dec), so `2026-12-24-day-off.sql` isn't run.
8. **Buddies:** Admin → Members → **No buddy**, for these two families.
9. **In the morning, Muheez tells them,** with the link: they tick before 11pm on Friday.

Their old accounts stay open until somebody closes them (migration-switch.md, "Closing their old accounts", with that night's times in `close-old-list.sql`). Until then, what they tick there isn't brought over, and **neither family is named in a move again**: go-live refuses it, because it would copy the old app's streaks over theirs.

## If a step fails

| Step | What members see | What to do | Who |
| --- | --- | --- | --- |
| No go, before the merge | Nothing | Nothing is on `main`, so there's nothing to undo. Say on #830 what stopped it and the new night | Reviewer, with Muheez |
| No go, after the merge | Nothing | **Revert the merge on `main`** and wait for green. Until then no urgent fix can go out, and the scheduled runs stop at the database-first check. Only before step 1: once updates are on production, `main` must keep them. | Reviewer |
| Backup or `check` | Nothing | Stop before step 1. Read the error and run it again once. Don't start the updates without a green backup | Reviewer |
| 1. Database updates | Nothing. Last night's app keeps working: it was checked against this whole database (old-app check), so it works with part of it too | Updates that applied stay, and the one that failed is rolled back. **The log's code decides. `40P01` or `55P03` means a table was in use:** check that nothing is running or waiting for **Backups**, then run Database migrations → `production` again, once. It applies only what's missing, then starts the app. **Any other code, or the same again: stop.** Nothing carries on by itself: the scheduled runs release only the app, never updates. The app isn't released: the scheduled runs stop at the database-first check, as they should. The log shows only the error's code and place (LOG-PRIVACY), and the full error is encrypted for the Reviewer. The builder whose update it is (from `c4-launch`'s list) fixes it forward in a new PR. Nothing more that night unless Muheez says so | Reviewer decides; the update's builder fixes |
| 2. The app | Last night's version: the candidate smoke stops it before production, or the production smoke rolls it back by itself | Read which smoke failed. If the summary says the smoke failed after the rollback too, it isn't the build (Pages, DNS or the database): tell Muheez at once. If it looks like a Pages blip, re-run the deploy once. **Otherwise hold it: Actions → Deploy to Cloudflare Pages → Disable workflow, at once.** Without that, the scheduled runs put the same version out again in the night, with nobody watching. Enable it again when the fix is ready to go out: nothing can be released while it's off, urgent fixes included. The database stays as it is | Reviewer; Claude 4 looks into the build |
| 3. Payments | If the deploy fails: nothing, the old version stays. If the health check fails after the deploy: checkouts may fail | Health failing after a deploy: Muheez pauses new checkouts with the `payments_checkout` switch (deployment-safety.md), then fix the secret the step names and run it again. Renewals and payments marked by hand carry on | Muheez (the switch and secrets); Reviewer reruns |
| 4. Watchdog | Nothing | The old watchdog keeps running if the deploy failed. A false "late job" email in the first 15 minutes: check that the run says "nothing left out", then run the step again | Reviewer |
| 5. Registration | If the deploy fails: nothing, the old Worker stays with its limit of 8 | Run it again once. If it still fails, leave it until Friday: 8 a minute only matters when many people join from one address, and sign-ups open on 30 December | Reviewer; Claude 5 looks into it |
| 6. Readiness | Depends on the row | A ❌ that wasn't in the day's list goes on #830 with the row's name, never a value | Reviewer |

**Never on the night:** a change by hand in the database, a restore over live data, or an update that already applied run a second time. (Running Database migrations again after a lock is fine: it skips those.) Updates only go forward: a fix is a new update through a PR, on another night.
