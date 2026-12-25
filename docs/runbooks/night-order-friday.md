# Release night: the order (Friday 25 December)

One version, `c4-friday` merged into `main` after the go: its database updates, then the app, then one Worker, `registration`. Times are Lagos. **The Reviewer runs every step from GitHub Actions on `main`.** GitHub doesn't stop to ask Muheez before a production run starts, so his yes comes first, for the updates and for every change on a screen. Builders don't push to `main` or open a PR from the merge (about 21:30) until the Reviewer posts "live" on #830.

It's the same night as Thursday's ([night-order.md](night-order.md)), with these differences:
- **`main` must be joined into `c4-friday` first,** in a particular way ("Before the night").
- **Two updates (`630000` and `690000`) wait for their tables,** and give up after 60 seconds with a code of their own, `P0001`.
- **One Worker, not three.** `payments` and `watchdog` don't change.
- **If the head is `c4-friday-2` (10-minute voice notes):** update `780000` waits for its table the same way, and the `files` Worker follows the app by itself. See "If the head is `c4-friday-2`" below.
- **The robot check on Join and event sign-ups (Turnstile) goes out switched off, and stays off tonight.**

**Muheez is needed from 23:10 to about 23:30,** for the checks that use his own sign-ins. Agree it with him in the day.

## Before the night

| When | What | Who |
| --- | --- | --- |
| Friday morning | **Thursday's version is live,** and its "live" is on #830. If it isn't, stop here: `c4-friday` holds Thursday's version too, so this order would release both. See "If a step fails" | Reviewer |
| Friday morning | **Actions → Deploy to Cloudflare Pages is enabled.** If Thursday's release was held by disabling it, step 1 would apply the updates and then couldn't start the app | Reviewer |
| Friday morning | **Join `main` into `c4-friday`** ("The join" below). Its head is then the frozen commit: post it on #830. From then only a Blocker or a Major gets in, by the Reviewer's decision, and the rows below are done again on the new head | Claude 4 |
| In the day | **The practice run on the frozen commit** (Update rehearsal → `production`, updates = the full 40-character commit, night `2026-12-25 23:15+01`): every update applied, no job failing on the first night, no flood of notices. **Write down how many updates it applied, and the first one:** the checks below compare with them. It must be after Thursday's "live", or it counts Thursday's updates too. Only one production dump at a time | Reviewer |
| In the day | The PR from `c4-friday` to `main`, and its checks. **"Main's app against this PR's schema" is green:** it's what makes a rollback of the app safe. Every red one is explained on #830 | Claude 4, Reviewer |
| In the day | **Production readiness (read-only)** once, and keep its list | Reviewer |
| 21:30 | **Go or no go** | Reviewer, with Muheez's yes |
| After the go | `c4-friday` merged into `main` (one squashed PR, no URGENT in its title). It's built but held for the night. Post the merge commit on #830. **From here until step 1 has run, no urgent fix can go out:** `main` has updates production lacks, so every release stops at the database-first check | Reviewer |
| By 22:30 | **`main` is green:** "Type check, lint, test, build" passed on the merge commit (about 4 minutes). The app isn't released without it | Reviewer |
| 22:30 | **Backup:** Backups → `backup`, `production`. Green, and its summary shows tonight's time | Reviewer |
| 22:45 | **Go live → `check`.** Expect: the number of updates still to apply is the number in the practice run, and the first one is the same (it prints the first five only); sign-in health OK; `wmt-registration-production` in the list of Workers | Reviewer |
| Just before 23:00 | **Can't be skipped.** Nothing is running or waiting in Actions for **Backups** or **Update rehearsal** on production. A backup holds every table until it ends. The updates wait behind it without stopping, and members' taps wait behind the updates and are refused after 8 seconds (tried by Claude 8, 24 Dec) | Reviewer |

### The join

Thursday's PR is squashed, so Git no longer sees that `main` and `c4-friday` share Thursday's version. **An ordinary merge of `main` gives 37 conflicts** (tried on 24 December with `d6af0edc` and `f7dbc565`), and settling them by hand could lose work. Two steps instead.

**1. First, `c4-launch` into Friday's line, the ordinary way, if it isn't there yet.** `c4-launch`'s last commit (`d35168ff`, "Reads through functions", eight updates) went out on Thursday but isn't in `c4-friday-2`: the two last share `d6af0edc`. Joined without it, step 2 would read those eight updates as something Friday took out, and leave them out (Claude 5, 24 Dec: 0 of 8 left). Check, and merge if needed:

```
git fetch origin main c4-launch c4-friday
git merge-base --is-ancestor origin/c4-launch origin/c4-friday && echo "c4-launch is in" || git merge --no-ff origin/c4-launch
```

- One conflict is expected, `src/routes/dev/undoMissedSample.ts` (a sample page): keep Friday's sample rows and take out `done` and `total`. Any other conflict: stop and ask.
- `tsc` must pass before the commit.

**2. Then `main`, telling Git what they share:**

```
tree=$(git merge-tree --write-tree --merge-base=origin/c4-launch origin/main HEAD)
join=$(git commit-tree "$tree" -p HEAD -p origin/main -m "c4-friday: bring in main (Thursday's release)")
git diff --stat HEAD "$join"
```

- **The `merge-tree` line must end without an error.** It prints a conflict if there is one.
- **The last line lists only what `main` gained outside `c4-launch`:** runbooks, scripts and workflows. Anything under `src/` or `supabase/` that isn't known: stop and ask.
- `origin/c4-launch` must be the commit that was merged on Thursday.

**3. After every join, check `main`'s update files,** and post the two numbers on #830: every file in `main`'s `supabase/migrations` must be in the result, each with the same contents.

```
total=0; same=0
while read -r mode type blob path; do total=$((total+1)); [ "$(git rev-parse -q --verify "$join:$path")" = "$blob" ] && same=$((same+1)) || echo "not the same: $path"; done < <(git ls-tree -r origin/main -- supabase/migrations)
echo "main's update files: $total; the same in the join: $same"
```

- **The two numbers must be equal** (259 and 259 on Thursday night). A file that's missing or different: stop and ask.
- Then push `$join` to `c4-friday`. The PR shows Friday's changes only.

### If the head is `c4-friday-2`

The Reviewer chooses between `9f40bc28` and `c4-friday-2` at 15:00 on Friday. `c4-friday-2` adds the 10-minute voice notes, with these differences on the night:
- **One more update, `780000` (files).** It lets the files table take notes up to 10 minutes. Like `630000` and `690000`, it waits up to 2 seconds at a time for the table and gives up after about 60 seconds with `P0001`, "files stayed in use too long; run this update again". Then: check Backups and run it again, once (the table in step 1).
- **`800000` (OWNER-ONLY, the last update; [night-order-monday.md](night-order-monday.md)) the same:** after about 60 seconds, `P0001` with "a table stayed in use too long; run this update again" means look at Backups and run it once more. Within a second or two, "has changed; update this migration" (also `P0001`) means stop.
- **The `files` Worker goes out after the app, by itself.** The last job of Deploy, **Production Workers after the release**, starts **Workers → `production`** at the same commit. Nothing to start by hand.
- **For those few minutes, a note over 5 minutes is refused** as too long, by the old Worker. The recording stays on the member's phone and can be sent again once the Worker is out. Nothing to do.
- **The order is the usual one:** `780000` (step 1), then the app (step 2), then the `files` Worker. The new Worker before `780000` would accept a note the database then refuses.

## The night

### 1. Database updates, 23:00 to about 23:05

**After 23:00**, when the 11pm lock has run: **Database migrations → `production`**, from `main`.
- It runs the whole database test suite first, about 4 minutes. Production isn't touched until about 23:04.
- Then it applies every update in one session, as the practice run did.
- **Watch it while it applies.** Look at Backups once more when the tests end, about 23:04: a late scheduled backup can start in those 4 minutes. **If one update sits for more than 10 seconds, look for a running backup and cancel the backup, not the updates.** They then go in by themselves.
- **`630000` (families), `640000` (refunds) and `690000` (big numbers), and `780000` (files) on `c4-friday-2`, need their tables to themselves.** They wait up to 2 seconds at a time, let go, and try again for up to 60 seconds. So this step can take a minute or two longer than Thursday's, and nobody using the app is refused.
- Then it starts **Deploy to Cloudflare Pages** by itself (step 2).

**Check:** the run is green, then **Go live → `check`** says 0 updates to apply.

### 2. The app, about 23:05 to 23:10

**Deploy to Cloudflare Pages** on `main` was started by step 1. Nothing to start by hand.
- The release candidate is smoked first. If that fails, production isn't touched.
- Then production is deployed and smoked. If that fails, it rolls back to Thursday's version by itself.

**Check:**
- The run is green, and its own page shows the merge commit posted on #830.
- In the build step's settings, `VITE_JOIN_TURNSTILE` is empty.
- In a private window, the sign-in page and the Join page open.
- Muheez, signed in on a phone: Today opens, and so do Settings, Community and the Admin home.
- On `c4-friday-2` only: the last job, **Production Workers after the release**, starts **Workers → `production`** for `files`. That run is green.
- The last job, **Production Workers after the release**, names `registration` (step 3). It also names `notify` and `quran`, only because they carry no stamp to compare: nothing to do. **If it names `payments` or `watchdog`, Thursday's step 3 or 4 wasn't done:** do it now, from night-order.md.

The scheduled runs then find production already on this commit and release nothing. **After a rollback they release it again:** see "If a step fails".

**23:15:** the first night's jobs run on the new database. Step 4 checks them.

### 3. Registration Worker, about 23:15

**Go live → `registration`**, after the app. It carries the robot check, **switched off**, so sign-ups work exactly as before.

**Check:**
- The step is green. Its log shows `REGISTRATION_LIMIT (30 requests/60s)` and `TURNSTILE_JOIN` as "off".
- An event page in a private window opens (don't register).
- Muheez: the Workers' `/health` monitors in UptimeRobot stay Up.

**Don't switch the robot check on tonight.** Leave the variable `JOIN_TURNSTILE` unset. It needs Muheez's two Cloudflare steps first (turnstile-join-steps.md), then staging, then its own order: the app first, then the Worker (turnstile-join.md). The Worker first would refuse every sign-up.

### 4. Last look, about 23:20 to 23:30

- **Production readiness (read-only)** on `main`. Compare it with the day's list.
  - "Watchdog status page" ✅ means every scheduled job is on time, the first night's included.
  - Any ❌ that wasn't in the day's list: see "If a step fails".
- Muheez: no new **WMT watchdog** issue in Sentry → `wmt-v2-workers`.
- The Reviewer posts **"live"** on #830, with the commit and the time. Builders can push again.

## If a step fails

| Step | What members see | What to do | Who |
| --- | --- | --- | --- |
| Thursday's version isn't live | Wednesday's version | Don't follow this order as it is. Either Thursday's version goes out alone tonight with night-order.md and this one moves a night, or both go out together: then the practice run is on `c4-friday` with both sets of updates, and Thursday's steps 3 and 4 are done as well. Moving a night is the safer one | Reviewer, with Muheez |
| The join has a conflict | Nothing | In step 1, only the sample page is expected. In step 2, `main` gained something `c4-friday` also changes. Settle that one file, and have it read. Don't fall back to an ordinary merge of `main` | Claude 4; Reviewer reads |
| The update files aren't all the same | Nothing | Step 3 found one of `main`'s update files missing or different in the join. Don't push it: post which file on #830 | Claude 4; Reviewer decides |
| No go, before the merge | Nothing | Nothing is on `main`, so there's nothing to undo. Say on #830 what stopped it and the new night. **Privacy and Terms say "Last updated 25 December 2026":** change both to the new date | Reviewer, with Muheez |
| No go, after the merge | Nothing | **Revert the merge on `main`** and wait for green. Until then no urgent fix can go out. Only before step 1: once updates are on production, `main` must keep them. The dates in Privacy and Terms, as above | Reviewer |
| Backup or `check` | Nothing | Stop before step 1. Read the error and run it again once. Don't start the updates without a green backup | Reviewer |
| 1. Database updates | Nothing. Thursday's app keeps working: it was checked against this whole database, so it works with part of it too | Updates that applied stay, and the one that failed is rolled back. Read the code and the last "Applying migration" line, then use the table below. Nothing carries on by itself: the scheduled runs release only the app, never updates | Reviewer decides; the update's builder fixes |
| 2. The app | Thursday's version: the candidate smoke stops it before production, or the production smoke rolls it back by itself | Read which smoke failed. If the summary says the smoke failed after the rollback too, it isn't the build (Pages, DNS or the database): tell Muheez at once. If it looks like a Pages blip, re-run the deploy once. **Otherwise hold it: Actions → Deploy to Cloudflare Pages → Disable workflow, at once.** Without that, the scheduled runs put the same version out again in the night, with nobody watching. Enable it again when the fix is ready to go out: nothing can be released while it's off, urgent fixes included. The database stays as it is | Reviewer; Claude 4 looks into the build |
| 2. The `files` Worker, on `c4-friday-2` | A note over 5 minutes is refused as too long; the recording stays on the phone | Start it by hand: **Actions → Workers**, target `production`, the merge commit. Run it once more if it fails. If it still fails, leave it for the day: notes up to 5 minutes work as before | Reviewer; Claude 4 looks into it |
| 3. Registration | If the deploy fails: nothing, Thursday's Worker stays | Run it again once. If it still fails, leave it for the next day: the robot check is off anyway, and it must be done before that is switched on | Reviewer; Claude 5 looks into it |
| 3. Sign-ups are refused after it | "We couldn't check this browser just now" | The check is on by mistake. Remove the variable `JOIN_TURNSTILE`, then run **Go live → `registration`** again | Reviewer; Muheez for the variable |
| 4. Readiness | Depends on the row | A ❌ that wasn't in the day's list goes on #830 with the row's name, never a value | Reviewer |

### Which code, in step 1

The log shows only the code and the update's name (LOG-PRIVACY). The full message is encrypted for the Reviewer.

| Code | Where | What it means | What to do |
| --- | --- | --- | --- |
| `40P01`, `55P03` | Any update | A table was in use | Check that nothing is running or waiting for **Backups**, then run Database migrations → `production` again, once |
| `P0001` | `630000`, `690000`, `780000` or `800000`, after about 60 seconds | Most likely the tables stayed in use for 60 seconds. The message says "stayed in use too long; run this update again", and the step took over a minute | The same: check Backups, then once more |
| `P0001` | `630000`, `690000`, `780000` or `800000`, within a second or two | The database isn't as the update expects ("not as expected", "has changed") | Stop |
| `P0001` | Any other update | The same: the database isn't as it expects | Stop |
| Anything else, or the same again | | | Stop. The builder whose update it is fixes it forward in a new PR. Nothing more that night unless Muheez says so |

`640000` gives `55P03`, not `P0001`, when its tables stayed in use for 60 seconds.

Running it again applies only what's missing, then starts the app. If a `P0001` was read wrongly, running it again does no harm: it stops in the same place.

**Never on the night:** a change by hand in the database, a restore over live data, or an update that already applied run a second time. Updates only go forward: a fix is a new update through a PR, on another night.

## Saturday morning, 26 December: sign-ups open about 07:30

Sign-ups stay closed after Friday night. Opening them is a live setting, so there's no merge, build or Worker deploy (go-live.md, "Opening sign-ups"). **On production it needs Muheez's yes on the morning.**

### Before 07:30

| What | How | Who |
| --- | --- | --- |
| Friday's version is what's live | The newest **Deploy to Cloudflare Pages** run on `main` is green and its commit is Friday's merge | Claude 4 |
| Nothing new is red | **Production readiness (read-only)** on `main`: the same list as Friday's last look (the optional `PAYSTACK_WEBHOOK_SECRET` only). No new **WMT watchdog** issue in Sentry | Claude 4 reads; Muheez for Sentry |
| The closed pages read right | `/join/2027`, the home page and the Store, signed out, at 390: "Sign-ups open on 30 December", "Opens 30 Dec", and "Sign up today" goes to the old app. That date is a day out until the switch, which is expected | Claude 4 |
| Registration is ready | The `registration` Worker's last deploy is green, and the robot check is still off (`JOIN_TURNSTILE` not set) | Reviewer |

Claude 4 posts "ready" on #830 with what each row showed, or the row that isn't. Nothing opens on a red row.

### 07:30: open

1. Muheez signs in: **Admin → Open or close sign-ups → Open sign-ups**, then confirms (it asks for the second sign-in step).
2. Only if Muheez can't: **Go live** (production) → step `oneoff`, script `sign-ups-open.sql`. The run's last line says `the_join_page_says_open: true`.
3. A Join page left open turns into the form within 20 seconds. Claude 4 checks `/join/2027` signed out: "Save your place" and the form; the home page says "Join WMT".

### One made-up sign-up, start to finish

Done once by the Reviewer, with Muheez's yes, on a phone at 390. The name is made up (`QA Saturday`), and the email is an address Muheez gives for it.

1. `/join/2027` → fill in the form → **Save your place**.
2. The sign-in code arrives at that address; the code signs in.
3. Today opens on the welcome for a new member. Admin → Sign-ups shows the place.

That place stays until Muheez says how to remove it. Nothing is deleted on the morning.

### If something is wrong: close again

| What members see | What to do | Who |
| --- | --- | --- |
| The form is refused, the code doesn't come, or a page errors | **Admin → Open or close sign-ups → Close sign-ups**, or `oneoff` with `sign-ups-close.sql`. Places already saved are kept. Then post on #830 which step failed, never a name or an email | Muheez or the Reviewer closes; the builder of the failing part looks into it |
| "We couldn't check this browser just now" | The robot check is on by mistake: as Friday's step 3 above | Reviewer; Muheez for the variable |

Sign-ups open again only with a new yes from Muheez.
