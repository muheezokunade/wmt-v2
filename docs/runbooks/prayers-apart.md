# PRAYERS-APART: runbook

The update is `supabase/migrations/20270222997500_prayers_apart.sql`, and the plan is `docs/design/prayers-apart-plan.md`.
From a start date, the five prayers are compulsory and are no longer part of the 80%.

## The plan for the week (Reviewer, #830 27 Dec 18:19)
- **Wednesday 30 December, 23:10:** the update goes live asleep, with branch 2's app and #988, and no date set. Every close and every screen stays as before, and phones pick up the new app.
- **Wednesday 30 December, about 23:45, once the release is checked:** the Reviewer runs `scripts/oneoff/prayers-apart-date.sql` (Reviewer, c707: Welcome shows the new words from 00:00 on the 31st, and the rules version records them only once the date is set).
  - Every day before 1 January still goes by the old rule. CHANGEOVER runs this way (`CHANGEOVER_DATE_30=1`): the 30th's closes after it, and the 31st's, come out exactly as with no date.
  - It sets WMT's date to 2027-01-01, and only that date, and prints before and after.
  - It refuses if the update isn't there, if a date is already set, or if any day from 1 January has closed.
  - Between then and midnight on the 31st, every screen and the closes of the 30th and 31st follow the old rule (PA-53b to PA-53d). What changes as soon as the date is set: the prayer MUST switch is refused (today's app shows "Every prayer is a must from 1 January." in its place; yesterday's app only its general error), and anyone agreeing to the rules is recorded under `2027-01` from their date plus one, as Welcome shows them.
- **Friday 1 January, 5:30 to 9am where each member is:** "Your five prayers stand on their own from today", once. A member from before the 1st who wasn't told that morning (paused, on leave, a free day) gets "Your five prayers stand on their own now" once, on the first morning they're back, for 90 days; not someone who joined after the 1st. `private.prayers_apart_told` keeps who was told, since notices are pruned after 30 days.
- **Thursday 31 December, about 19:00:** Claude 4's evening notice, `scripts/oneoff/prayers-apart-eve.sql`. It refuses if the date isn't set.
- **The way back:** `scripts/oneoff/prayers-apart-date-back.sql` clears the date. It works only until the first day from 1 January closes in WMT.
- **Saturday 2 January, after the 1st has closed everywhere (Auckland to Toronto):** the first-closes check, below.
- **Friday 8 January:** #989 (`20270222997900`).

## Turning it on
- **Who sets it:** the Reviewer, with Muheez's yes. Members and owners can't set it from the app.
- **The setting:** `space_settings.prayers_apart_from`, one per Space. For WMT it is `2027-01-01`, set on Wednesday 30 December at about 23:45, after the release:
  ```sql
  update public.space_settings set prayers_apart_from = date '2027-01-01' where space_id = '<WMT space id>';
  ```
- **While it's empty,** every close and every screen works exactly as before. `prayers_apart.test.sql` PA-1 to PA-5 prove this.
- **When it can be set:** what matters is what has already closed in that Space, not the clock.
  - A date can be set, moved or cleared only while no day from it on has closed there (`prayers_apart_started`).
  - A new date must come after every day already closed there (`prayers_apart_past`).
  - So even on Thursday 31 December at 23:10 Lagos (the way back and setting it again), 1 January can still be set, even though Kuala Lumpur has started it, because nobody has closed it yet. PA-52 to PA-55 test this with members in Lagos, London and Kuala Lumpur.
- **The rule switch:** `space_settings.prayers_compulsory`, on by default. Switching it off affects only days closed after the change.

## Checking
- **The pretend day** (`scripts/pretend-day/run.sh`) runs the update asleep by default; with `PRETEND_APART=1` the pretend group gets the rule from 12 January. Three kinds check it: `prayer_left`, `only_prayers` and `excused_nothing`. Other kinds' answers switch to "own actions only" where the release has the update.
- **Who sees what:** only the member sees which prayer was left; anyone else reads a day missed for a prayer as a MUST left, with her own actions and never a prayer. `private.day_prayers` has no grants. A week later, `20270222997900` takes `pct` and `must_missed` on `day_results` away from members and gives admins one "compulsory" form with no %, counts or list; it waits so that yesterday's app, which reads those, has gone.
- **Yesterday's app** (a phone that hasn't taken the new version): it sees every unticked compulsory prayer as a MUST, on Today and on the member's missed-day page, so it never says she's on track while a prayer is open. It still counts the prayers in its own %, so with every prayer ticked and her own actions under 80% it can show "on track" until the close. The close and every result come from the server and are right. To check a member's day by hand, use the service role only:
  ```sql
  select * from private.day_prayers where space_id = '<space>' and day = '<day>';
  ```
  This is for counts only. Never paste a row or a member's name on the board.

- **The first closes** (`scripts/oneoff/prayers-apart-first-closes.sql`): read-only. The Reviewer runs it through go-live's `oneoff` step (script `prayers-apart-first-closes.sql`), as with the other read-only checks; it is merged from main ahead of the update, and says "not in yet" and stops with an error on a database without it. It works out every day closed in WMT from the start date again, by its own arithmetic (the rule is written out in the file, not called), and compares it with what the close stored: the status, her own numbers and %, MUST missed and the member's prayers row. It prints right and wrong, by day and by reason, and how many days before the start date the close changed after the release (by the old rule, and whether any has a prayers row). The release time defaults to Wednesday 30 December 23:10 Lagos (`-v fc_released=` overrides it; empty stops with an error). Excused days are never shown: they have no reason of their own, and nothing printed counts them.
  If any day is wrong, `prayers-apart-first-closes.private.sql` (go-live encrypts its output to the Reviewer) lists each by member id and day, with the stored status and the right one, nothing more. Recount a wrong day with `private.close_member_day(space, member, day)` once the cause is fixed. The race tests run it on the pretend New Year, and on one with two days spoiled to show it finds them (`prayers-apart-first-closes.test.sh`), and check its two stops (`prayers-apart-first-closes-guard.test.sh`).

## Undo
- **Run** `scripts/oneoff/2027-01-prayers-apart-undo.sql`, and revert `src/lib/history.ts` and `src/lib/adminMissed.ts` with it (they call `my_day_results` and `admin_day_pcts`). It reverses every patch from the live function bodies, so it refuses if any of them has changed since.
- **It undoes Claude 4's rules version too** (`20270222997550`), first, because it reads the date: `accept_covenant` and `complete_onboarding` get their bodies from before it.
- **After it,** functions, grants, policies and triggers are identical to before the update. This was checked against #908's head, and re-applying the update gives 0 differences.
- **Days already closed** keep their status. To recount one under the old rule, call `private.close_member_day(space, member, day)` once for each day.

## Known gap: Isha after the lock
- **The case:** with an 11pm lock, Isha can begin after the lock, far north in summer or in a Space with an early lock. The server doesn't know prayer times, so an unticked Isha would still make that day missed.
- **What we do:** nothing until a member there joins (Reviewer, #830 27 Dec 16:50). No current member is affected.
- **When it matters:** the options are in the plan, section 3.
