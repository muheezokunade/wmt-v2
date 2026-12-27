# PRAYERS-APART: runbook

The update is `supabase/migrations/20270222997500_prayers_apart.sql`, and the plan is `docs/design/prayers-apart-plan.md`.
From a start date, the five prayers are compulsory and are no longer part of the 80%.

## Turning it on
- **Who sets it:** the Reviewer, with Muheez's yes. Members and owners can't set it from the app.
- **The setting:** `space_settings.prayers_apart_from`, one per Space. For WMT it is `2027-01-01`, set before the release on 31 December at 23:10:
  ```sql
  update public.space_settings set prayers_apart_from = date '2027-01-01' where space_id = '<WMT space id>';
  ```
- **While it's empty,** every close and every screen works exactly as before. `prayers_apart.test.sql` PA-1 to PA-5 prove this.
- **It must be a future date:** a day that has already come in UTC+14 is refused. Once the date has come, nobody can change or clear it (`prayers_apart_started`).
- **The rule switch:** `space_settings.prayers_compulsory`, on by default. Switching it off affects only days closed after the change.

## Checking
- **The pretend day** (`scripts/pretend-day/run.sh`) gives the pretend group the same rule from 13 January. Three kinds check it: `prayer_left`, `only_prayers` and `excused_nothing`. Other kinds' answers switch to "own actions only" where the release has the update.
- **Who sees what:** only the member sees which prayer was left. Every other reader shows a MUST left undone. `private.day_prayers` has no grants. To check a member's day by hand, use the service role only:
  ```sql
  select * from private.day_prayers where space_id = '<space>' and day = '<day>';
  ```
  This is for counts only. Never paste a row or a member's name on the board.

## Undo
- **Run** `scripts/oneoff/2027-01-prayers-apart-undo.sql`. It reverses every patch from the live function bodies, so it refuses if any of them has changed since.
- **After it,** functions, grants, policies and triggers are identical to before the update. This was checked against #908's head, and re-applying the update gives 0 differences.
- **Days already closed** keep their status. To recount one under the old rule, call `private.close_member_day(space, member, day)` once for each day.

## Known gap: Isha after the lock
- **The case:** with an 11pm lock, Isha can begin after the lock, far north in summer or in a Space with an early lock. The server doesn't know prayer times, so an unticked Isha would still make that day missed.
- **What we do:** nothing until a member there joins (Reviewer, #830 27 Dec 16:50). No current member is affected.
- **When it matters:** the options are in the plan, section 3.
