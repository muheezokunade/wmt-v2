# Release night: the order (Monday 28 December)

One version, `c5-monday`, merged into `main` after the go: one database update, then the app. Times are Lagos. **The Reviewer runs every step from GitHub Actions on `main`**, after Muheez's yes, as on Friday ([night-order-friday.md](night-order-friday.md)). Builders don't push to `main` until the Reviewer posts "live" on #830.

**What `c5-monday` is** (Reviewer, #830, 24 Dec 12:15): Friday's version (`c4-friday-2`) joined with `main` after Friday's release, then `c5-main-address` (`29fcbe8f`), then OWNER-ONLY.

It's Friday's night, with these differences:
- **One update, `20270222800000` (OWNER-ONLY).** It changes who can read what, and adds one function. No table changes and no row changes.
- **No Worker.** The files and payments Workers already follow the database: nothing goes out after the app.
- **Privacy's four new sentences go live with the app, dated 28 December.** Terms doesn't change.
- **The main address code goes out, and does nothing until the morning.** It acts only on `wemovetomorrow.com`, which still points at the old app until 07:00 on the 29th ([main-address.md](main-address.md), part C).
- **Muheez is needed from about 23:10 to 23:30**, as the owner, and one admin for a minute (see step 2).

## Before the night

As Friday's table, with `c5-monday` in place of `c4-friday`:
- **Friday's version is live, and its "live" is on #830.** If it isn't, stop: `c5-monday` holds Friday's version too.
- **The join:** Friday's PR is squashed, so join `main` the way Friday's page shows ("The join"), with `--merge-base` at the commit merged on Friday. Then `c5-main-address` and OWNER-ONLY go in as ordinary merges. Post the head on #830; it's then frozen.
- **The practice run** on the frozen commit (Update rehearsal → `production`, night `2026-12-28 23:15+01`): it should apply one update, `20270222800000`. If it shows more, Friday's weren't all applied: stop and say so on #830.
- **The PR's checks:** "Main's app against this PR's schema" green (see "If a step fails"). The end-to-end run from Actions on the head is green.

## The night

### 1. The database update, 23:00 to about 23:05

**Database migrations → `production`**, from `main`, after 23:00, as Friday's step 1.
- **`800000` changes the rules on some busy tables** (members, files, payments and others). Each change needs its table to itself for a moment. Like `780000`, it waits up to 2 seconds at a time, lets go and tries again, for up to 60 seconds, so nobody using the app waits behind it. It went in after 4 seconds here while another session held the members table for 5.
- **If it stops with `P0001`, "a table stayed in use too long; run this update again":** none of its rules changed: they're all changed in one statement, before anything else in it (tried here: `supabase/tests/owner_only_wait_local.sh`). Look at Backups (a running backup holds every table), then run it again, once.

- **Between this update and the app (a few minutes), an admin still on Friday's app sees the new rules on the old screens:** Payments shows its "couldn't load" message, Free days opens but adding or removing one is refused, an event shows its count with an empty list, and Members shows no emails. That isn't a fault; step 2 brings the screens that match.

**Check:** the run is green, then **Go live → `check`** says 0 updates to apply.

### 2. The app, about 23:05 to 23:10

**Deploy to Cloudflare Pages**, started by step 1, as on Friday.

**Check (Muheez, signed in as the owner):**
- Admin home opens, and its menu has **Payments** and **Free days**. Payments opens with its list.
- Members: a member's page shows **Show WhatsApp number**. The owner's search still finds a member by email.

**Check (one admin, for a minute):**
- Admin home's menu has **no Payments and no Free days**.
- Members searches by "Name or family". A member's page shows the membership's state with no date, and no Deactivate.
- Opening `/admin/payments` says "Only the group owner can see payments."
- **Don't press Show WhatsApp number to test it:** each look goes in the owner's log. The database test covers it.

**Check (anyone, private window):** `app.wemovetomorrow.com` and `wmt-v2.pages.dev` open as before. The main address code changes nothing there ([main-address.md](main-address.md), part B).

**23:15:** the first night's jobs run, as Friday's step 4. Nothing in them changes with OWNER-ONLY.

**After the checks:** Actions → **Address check** → `before` (#853). It notes the email and signing records as they are tonight, after Saturday's Brevo records, for the `after` run at 07:00. It must be green.

## If a step fails

- **Step 1 fails with anything but `P0001`:** `800000` goes in whole or not at all, so nothing of it was applied. Stop, and post the error on #830 without any member's name.
- **The app has to go back to Friday's version** after `800000` went in: Friday's app still works for members and the owner. For an admin, Payments shows its "couldn't load" message, Free days opens but adding or removing one is refused, an event shows its count with an empty list, and Members shows no emails. Nothing is wrong in the data, and `800000` stays. Release the app again once it's fixed.
- **The database has to go back:** not tonight. `800000` only narrows who can read what; leaving it in place is safe. If it must be undone, the Reviewer asks Muheez first.

## The morning after

**07:00, 29 December:** the main address, as [main-address.md](main-address.md) part C onwards, with Muheez.
