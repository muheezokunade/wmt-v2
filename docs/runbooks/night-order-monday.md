# Release night: the admin limits and the main address (Friday 25 December, or Saturday 26)

> **Moved from Monday (Muheez, 24 Dec, #830 21:35).** The admin limits (OWNER-ONLY) and the main address code go out with Friday's version, `c5-friday`, or on Saturday night if they aren't ready. Monday has no release now. This page is what's different from [night-order-friday.md](night-order-friday.md), which stays the order for the night.

One version, `c5-friday`, merged into `main` after the go: the database updates, then the app, then the Workers. Times are Lagos. **The Reviewer runs every step from GitHub Actions on `main`**, after Muheez's yes, as on Friday ([night-order-friday.md](night-order-friday.md)). Builders don't push to `main` until the Reviewer posts "live" on #830.

**What `c5-friday` is** (Reviewer, #830, 24 Dec 21:35 and 22:41): Friday's version (`c4-friday-2`), with `c4-launch` merged the ordinary way and `main` joined after Thursday's release; then `c4-first-month`, `c5-main-address` with the new dates, #820 (the Brevo limits) and OWNER-ONLY.

**Its last push, `9da9a315`** (25 Dec morning, Muheez's yes through the Reviewer, #830 06:12 and 06:56): **Today as before** (`c4-today-back`: the old page on a phone, two columns on a laptop, "You start tomorrow" for a new member), signing in from an old address (`c4-moved-here`, `c4-no-membership`), the Safari fix for the end of joining and the free-name fix (`c5-manifesto-safari`), and `main` `46a1353a`. From that push `c5-friday` is closed except for faults found in it. There is no "new look" for Today in this release.

It's Friday's night ([night-order-friday.md](night-order-friday.md)), with these differences:
- **One more update, the last: `20270222800000` (OWNER-ONLY).** It changes who can read what, and adds one function. No table changes and no row changes.
- **The watchdog Worker** carries #820's alert words; it goes out with the other Workers after the app, as Friday's page says.
- **Privacy goes live with the app, dated 25 December** (26 December if it's Saturday): OWNER-ONLY's four sentences, and Brevo in place of Resend. Terms doesn't change.
- **The main address code goes out, and does nothing until Sunday.** It acts only on `wemovetomorrow.com`, which still points at the old app until about 12:00 on Sunday 27th ([main-address.md](main-address.md), part C).
- **The sign-in email limit (#820): production stays at 100 an hour until this is released.** After the app, the Reviewer runs **Auth email settings → `production`**, which sets 250 an hour from `supabase/auth.json`.
- **Muheez is needed from about 23:10 to 23:30**, as the owner, and one admin for a minute (see step 2).

## Before the night

As Friday's table, with `c5-friday` in place of `c4-friday`:
- **The join** is done as Friday's page shows ("The join"), and the check of `main`'s update files is posted after every join: all the same.
- **The practice run** on the frozen commit (Update rehearsal → `production`, night `2026-12-25 23:15+01`): `800000` is the **last** update it applies. If it stops on `800000` with "has changed; update this migration", a rule it rewrites changed on `main`: stop and say which on #830 (on 24 Dec, `payment_methods_select` had, and was taken out of its list).
- **The PR's checks:** "Main's app against this PR's schema" green (see "If a step fails"). The end-to-end run from Actions on the head is green.

## The night

### 1. The database updates, from 23:00

**Database migrations → `production`**, from `main`, after 23:00, as Friday's step 1. `800000` is the last of them.
- **`800000` changes the rules on some busy tables** (members, files, payments and others). Each change needs its table to itself for a moment. Each try waits at most 400 ms for each table and changes every rule at once. If any table is busy, the whole try is undone, so nothing stays held, and it tries again, for up to 60 seconds in all. Here it went in 4.6 seconds after it started, while another session held the members table for 5 (taken half a second before), and members' reads stayed under 1.5 seconds the whole time (`owner_only_wait_before_800000.sh`, check 5; Claude 4, #830 25 Dec).
- **If it stops with `P0001` after about 60 seconds, "a table stayed in use too long; run this update again":** none of its rules changed: they're all changed in one statement, before anything else in it (tried here: `supabase/tests/owner_only_wait_before_800000.sh`). Look at Backups (a running backup holds every table), then run it again, once.

- **Between this update and the app (a few minutes), an admin still on Thursday's app sees the new rules on the old screens:** Payments shows its "couldn't load" message, Free days opens but adding or removing one is refused, an event shows its count with an empty list, and Members shows no emails. That isn't a fault; step 2 brings the screens that match.

**Check:** the run is green, then **Go live → `check`** says 0 updates to apply.

### 2. The app, about 23:10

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

**After the checks:** Actions → **Address check** → `before` (#853). It notes the email and signing records as they are tonight, for the `after` run on Sunday. It must be green. Until the nameservers have moved (C7), put the new zone's two nameservers in **new_nameservers**.

## If a step fails

- **Step 1 fails with anything but that `P0001` after about 60 seconds:** `800000` goes in whole or not at all, so nothing of it was applied. Stop, and post the error on #830 without any member's name. **A `P0001` within a second or two, "has changed; update this migration", is a stop too:** a rule it rewrites isn't what it expects. Don't run it again. (Friday's "Which code, in step 1" table says the same, #850.)
- **The app has to go back to Thursday's version** after `800000` went in: Thursday's app still works for members and the owner. For an admin, Payments shows its "couldn't load" message, Free days opens but adding or removing one is refused, an event shows its count with an empty list, and Members shows no emails. Nothing is wrong in the data, and `800000` stays. Release the app again once it's fixed.
- **The database has to go back:** not tonight. `800000` only narrows who can read what; leaving it in place is safe. If it must be undone, the Reviewer asks Muheez first.

## The days after

- **Saturday 26 December, about 07:30:** sign-ups open ([night-order-friday.md](night-order-friday.md), Saturday morning).
- **Sunday 27 December, about 12:00:** the main address, as [main-address.md](main-address.md) part C onwards, with Muheez. The Reviewer chooses plan A or plan B at 10:00.
