> **Superseded in part by the Reviewer's c591 (#830, 27 Dec 06:31), built in `20270222899000`:** a reason is required,
> there are two ways to end a running pause ("End it from today", "It was a mistake: count the days too"), the sheet shows
> a dry run from `admin_end_pause_preview`, and everything goes through the app's own steps (the pause is cancelled and the
> days that stay paused are put back as pauses). See the migration's header. The rest below is the first plan.

# End this pause: one-page plan (Claude 4, 27 Dec)

**PAUSE-FEE (Muheez, 28 Dec; 20270222996000): a pause made from 1 January 2027 on doesn't move the fee date.** What this plan says about the fee date holds only for a pause made before that, and only for the days that same pause had added. In the free days a pause goes on moving their end.

For the Reviewer (#830, 26 Dec 23:21). Pictures are on `c4-pictures` in `end-pause/`, beside the Requests page as it is now. No database change until the plan is read and a number given.

## The gap
An admin can pause a member (`admin_create_pause`), and approve a member's request, but nobody can end a pause that has started. If the wrong person was picked, only a hand edit undoes it.

## What the admin sees
- **Requests, "Last 30 days":** every approved pause that hasn't ended gets one soft button under it. **"End this pause"** once it has started; **"Cancel this pause"** before then.
- **The sheet** names the member and their family first, then the dates, then what will happen, in plain words, before anything changes:
  - *Started:* "Today stays paused. Her actions count again from tomorrow, Mon 28 Dec." · "The days already paused stay paused, and her streak is safe." · "Her fee date moves back 4 days, from 14 Feb to 10 Feb." · "She's told at once." Buttons: **End the pause** · Keep it.
  - *Not started:* "It hasn't started, so nothing was paused. Any leave days it gave back are booked again." Fee line as above. Buttons: **Cancel the pause** · Keep it.
- **Before a pause is saved** ("Pause them"), a sheet shows it once more: "Pause Zainab?", "Zainab · Sabr", "All her actions, Sun 27 Dec to Tue 29 Dec (3 days).", "Her fee date moves 3 days later, from 10 Feb to 13 Feb." (only for someone paying now), "She's told at once." Buttons: **Pause Zainab** · Go back.
- "Today" and "tomorrow" are the **member's**, from the server, not the admin's phone.

## Today or tomorrow: tomorrow, always
A started pause ends at the end of the member's today, and they count again from tomorrow. Why:
- Their whole day ran as a paused one. No morning plan, no 8pm nudge and no last call were sent, and Today said "Ticking is paused".
- Ending it in the evening and counting today could make today a missed day, with a voice note or donation owed, that nobody warned them about.
- Tomorrow starts with the morning plan, like any other day.

The cost is that a wrong pick started today keeps one paused day: the streak is safe, there's no XP, and the fee moves 1 day. **Question for Reviewer:** is that acceptable, or should a pause that started today be cancelled outright, with today counting as normal?

## What happens to everything else
- **Days already closed as paused:** stay paused, with no XP and the streak safe. Nothing is reopened or closed again: reclosing could make a missed day out of a day they were told was paused.
- **The fee date:** moves back by the days they won't use, i.e. the old end minus today. `pause_moves_fee` today runs only when a pause is added or cancelled, so a new trigger, `pauses_end_moves_fee`, runs on `update of end_day`. It follows the same rules: the active or trialing subscription, row-locked, free days counted only from `free_from`, and audit-logged. It never moves the fee date before the day after the pause ends. Cancelling a pause that hasn't started uses the existing cancel path, which moves the whole length back.
- **Leave days the pause gave back:** for the days after the new end, they're booked again if the month's allowance still has room. Otherwise the member gets the existing "counts again" notice. This is `pause_cancelled_leave_returns`, made to work from a date.
- **Partial pauses** (some actions): the request's `end_day` moves to today, and the actions count again from tomorrow. There's no fee and no `pauses` row.
- **Family:** "On pause" goes away from tomorrow. The family is told nothing else, as now.
- **The member's notice:** "Your pause has ended" with "An admin ended it. Your actions count again from tomorrow, Mon 28 Dec. Days already paused stay paused." Before it starts, the notice is "Your pause is cancelled" with "An admin cancelled it before it started. Your actions count as normal." It's not urgent, so quiet hours hold it. No reward words.
- **Their pause screen** shows the new dates, with "Ended early by an admin."

## Database (one migration, number when you've read this)
- `pause_requests`: add `ended_early_on date`, `ended_by uuid`, and `ended_from date` (the end it had before).
- `public.admin_end_pause(p_request uuid)`:
  - Checks `require_admin` for the request's Space. Takes `lock_pauses(space, member)` and then the request row, `for update`. Refuses unless the request is approved and its end is today or later (the member's today).
  - *Not started:* cancels the pause (`cancelled_at`), and the existing triggers move the fee back, return the leave days and cancel the request.
  - *Started:* sets `end_day` to today on the pause and on the request, and moves the fee and the leave days as above.
  - Writes the audit row `pause.ended_by_admin` (from, old end, new end, by), queues the notice, and returns nothing.
- `pause_requests_for_admin` adds `ending: {today, fee_now, fee_after}` to approved pauses that haven't ended, and the member's `gender`.
- Busy tables: `pauses` and `subscriptions` are taken together first, as the update rules say.

## Tests
- pgTAP:
  - ended mid-pause: today stays paused, tomorrow counts, and closed days are unchanged;
  - the fee moves back by exactly the unused days (trial members from `free_from`), and never before the day after;
  - leave days are given back, with and without room in the month;
  - a pause that hasn't started is cancelled entirely;
  - a partial pause ends;
  - only admins can end one, only an approved one, and not one already over;
  - the member's own time zone decides "today";
  - the notice and the audit row are written, and nobody else is told.
- Race tests:
  - two admins ending the same pause at once: one ends it, and the fee moves once;
  - an end while the member's day closes.
- Browser test: the sheet names the member, family and dates; Keep it changes nothing. Dawn and Dusk at 390.

## Order
1. This plan and the pictures (now).
2. The migration and pgTAP, once numbered.
3. The screens wired to it, behind nothing (it's an admin tool), after Muheez's yes to the pictures.
