# PRAYERS-APART: plan (Claude 5, 27 Dec)

For the Reviewer (#830, 27 Dec 16:15 and 16:29). Muheez's rule, settled: **the five prayers are compulsory, and they no
longer count towards the 80%.** A day counts when all five due prayers are ticked **and** the member's own actions reach
the standard (with every own MUST done). Plan only: no database change and no code on the real page until the plan is
read, the pictures have Muheez's yes, and not before 11 January. Pictures are on `screens-claude-5` in
`prayers-apart/`, beside Today as it is now.

## The rule in one place

One new function, `private.prayers_apart_judge(space, user, day)`, called by the close for days on or after the start
date. It returns what the close stores today plus two numbers:

| Stored on `day_results` | Days before the start | Days from the start |
|---|---|---|
| `tasks_total`, `tasks_done`, `pct` | every action, prayers included | **own actions only** |
| `prayers_due`, `prayers_done` (new, nullable) | `null` | the prayers due that day, and how many were ticked |
| `must_missed` | any MUST, prayers included | own MUSTs only |

Status, in this order (blocked days and pardons as today):
1. Ticking blocked at the lock → `missed` (reason `overdue`), as today.
2. `prayers_compulsory` on and `prayers_done < prayers_due` → `missed` (new reason `prayer`).
3. An own MUST missed and the MUST rule on → `missed` (reason `must`).
4. No own actions that day: the prayers decide it. All due prayers ticked → `perfect`; none due → `no_tasks`.
5. All own actions and all due prayers done → `perfect`; own ≥ standard → `met`; else `missed` (reason `under`).
6. Then pardons and Undo turn `missed` into `pardoned`, unchanged.

**The one setting** (on `space_settings`, so it's per Space like the 80% and the MUST rule):
- `prayers_compulsory boolean not null default true`: step 2 above. Muheez's rule is "on"; switched off, prayers neither
  count for the 80% nor fail the day (they'd be a group you tick for yourself). Owner settings don't show it for now.
- `prayers_apart_from date` (null = the old rule everywhere): the start date. See below.

## 1. Every place that counts a day's actions

What each would show from the start date. "Follows the close" means it reads `day_results.status` and needs no change
of its own.

| Place | Today | From the start |
|---|---|---|
| **The day's close** (`close_member_day`) | counts prayers with everything | calls the judge; FIRST-PRAYERS' own patch is skipped for these days (the judge has the first-day rule inside) |
| **Today's dial and list ring** | done / total, prayers in | own actions only. Empty when there are none (then the prayers group carries the day) |
| **"N more for 80%"** (`listSub`, `score()`) | prayers in | own actions only. When own is met but prayers are open: "Own actions done. 2 prayers left." |
| **Today after the close** | "Today didn't count" + reason on the dial | new reason line: "Asr not ticked: a missed day." (names the prayers, member only) |
| **Family view** (`family_space`, `FamilyStrip`) | %, "N MUSTs left" | % of own actions; prayers as a count only after the close: "Missed · 2 prayers". Never which. Nothing about prayers during the day (see Excused days) |
| **Buddy card** (`BuddyCard`, `buddy.ts`) | %, MUSTs left | the same as family |
| **Missed-day page** (`missed_day_page`, `MissedDayView`) | the day's list and the reason | member: "Prayers: Asr was not ticked." plus own actions with their %. Family, buddy, admin: "2 of 5 prayers not ticked" |
| **Admin missed days** (`missed_days_for_admin`, `MissedDays`) | reason `must` / `under` / `overdue` | adds `prayer`, as a count |
| **Week and month** (`my_weekly_story`, `month_recap`, `WeeklyReview`, `MonthReview`) | days met, % | follows the close; the % line becomes own actions; adds "Prayers: all five on 26 of 28 days" (member only) |
| **Medals, streaks, belts** (`refresh_streak`, rewards engine) | from status | follows the close. "Perfect day" now means all five prayers and every own action |
| **Season** (`season_points`), **leaderboard**, **family XP** (`family_day_xp`) | from status | follows the close |
| **Share cards** (`my_share_cards`, `drawShareCard`) | "N/M actions", % | own actions; a perfect-day card says "All five prayers" as its second line |
| **Coach** (`workers/coach/src/prompt.ts`) | — | one line in the prompt: the five prayers are separate and compulsory; plan own actions around them, never count them in |
| **My progress** (#978) | salah boxes beside the actions | salah stays its own page; the "days that counted" belt follows the close; the actions % is own only |
| **Notices** (`queue_due_notifications`) | 8pm nudge, last call on % | see "Notices" below |
| **Undo** (`missed_day_undos`) | missed → pardoned | unchanged |
| **Late ticks, Slept off** (`set_task_done`, `slept_off_day`) | re-close the day | re-close through the same judge, so the day's own date decides the rule |
| **Owed items** (`sync_miss_items`) | voided on `met` above the standard | unchanged: it already asks for `met`, and the % it reads becomes own actions |
| **Website** (`Website.tsx`) | "A day counts at 80% by 11pm" | "Pray all five and tick at least 80% of your own actions by 11pm." |
| **Terms** (`Terms.tsx` §3) | "80% of that day's tasks" | "all five daily prayers that are due, and your group's standard (80% for WMT) of your own tasks" |
| **How it works** (`/learn`) | 80% of everything | the same sentence as the website |
| **Welcome** (`Welcome.tsx:545`) | "Your five prayers count from your first day too." | "Your five prayers come first and must all be ticked. These are extra: 80% of them counts the day." |

Wording changes go to Muheez with pictures, as always.

## 2. The start date

- `space_settings.prayers_apart_from`, a date in the members' calendar. My suggestion: **Monday 11 January** or the first
  Monday after Muheez's yes.
- The close reads it against **the day being closed**, never against today. So a day before it, closed again for any
  reason (a late tick, Slept off, an Undo, an admin recount), keeps the old rule for good, and a day on or after it always
  uses the new one.
- It can be set only to a future date, and once that date has come it can't be changed or cleared (a trigger refuses).
  Turning the rule off later is `prayers_compulsory = false`, which also only affects days closed after that.
- The morning before, everyone gets one notice ("From tomorrow your five prayers stand on their own…"), the same way
  FIRST-PRAYERS told people.

## 3. Edge days

| Day | What happens |
|---|---|
| No own actions that day | the five prayers decide it: all ticked → perfect; one left → missed (`prayer`) |
| Only prayers on the list, ever (no goals yet) | the same. Today shows the prayers group and "No actions of your own today" |
| The first day the prayers count (FIRST-PRAYERS) | prayers can't make it missed: `prayers_due` is stored as the five, but step 2 is skipped that day; judged on own actions |
| A day off, a pause, leave, a free day | as today: `paused` / `leave` / `free`, nothing counts. A partial pause that pauses the prayers (PAUSE-PRAYERS) makes them not due |
| Slept off | the reopened day re-closes through the judge; ticking the missing prayer can turn it round |
| Set-aside actions (excused days, partial pause) | exactly as today: out of the own total |
| Excused days | the five prayers are **not due** (`prayers_due = 0`). Today still shows them as "Remember Allaah", tickable, counting for nothing. See below |
| "Perfect day" | all due prayers and every own action ticked |
| Before the member's first counted day (NEWCOMERS) | `no_tasks`, as today |
| A prayer marked MUST | the switch has nothing left to do (see below) |

**Excused days, without anyone else seeing why.** The server already knows (`private.is_excused`). On those days the
prayers are not due, so they can never make the day missed. To keep that private:
- Family, buddy and admins never see a prayer count during the day, for anyone: only after the close, and only on a day
  missed for prayers. An excused day can't be one, so it looks exactly like a day where all five were ticked.
- The member's own Today and missed-day page say "Remember Allaah", as now.

**What the server doesn't know: a prayer whose time hasn't come by the lock.** With an 11pm lock this happens in summer
far north (Isha after 11pm or none), or in a Space whose owner sets an early lock. The server keeps a member's place
(`prayer_locations`, `profiles.prayer_city`) but never their prayer times; the app works them out. Making this case
fair needs the server to know Isha's time for that member and day. I've stopped there and built nothing. Options for
the Reviewer: (a) a server-side prayer-time function from the saved place and method, (b) treat Isha as not due when the
lock is before 23:30 local and the member's latitude is above 48°, (c) leave it until a member there joins. I'd choose
(c) with a line in the plan's runbook: none of today's members are affected.

**The "make this prayer a MUST" switch** (Settings → "Prayers you must not miss", `set_salah_must`): every prayer is now
compulsory, so from the start date the section is hidden and `set_salah_must` refuses with `prayers_apart`. The `must`
values on the built-in actions are left as they are (nothing deleted), ignored by the judge, and used again only by days
before the start date.

## Notices

- **Last call** (already exists, one hour before the lock): sent when own actions are under the standard **or** a due
  prayer is unticked. Its text names the prayers: "Asr and Isha still unticked, and 2 more of your own." / "Isha still
  unticked." / "2 more and today counts." No new notice. On excused days prayers are never named.
- **8pm nudge:** counts own actions only, like FIRST-PRAYERS' patch.
- **Morning plan:** "N actions today" counts own actions; the prayers aren't in the number.

## 4. How Today shows it

Pictures on `screens-claude-5` (`04606de`), 390, Dawn and Dusk: `prayers-apart/today-pair-dawn.png` and
`today-pair-dusk.png` (Today now on the left, the sketch on the right), and each side on its own. The sample day is
/dev/today at 2:30pm: 13 actions, of which 5 are prayers (2 ticked) and 8 are her own (5 ticked). In the sketch:
- The dial and the list ring are the member's own actions: "62% of your own · 2 more for 80%", "5 of 8 done" (now: 53%,
  "7 of 13", "4 more for 80%"). The header says "2 to go".
- Above "Today's actions", a small **Prayers** group with its own count and ring, "2 of 5 · all five, every day": the
  five in a row, each a small tick with its name and time (sample Lagos times: this machine can't reach the times
  service). Ticking one works as now (same `set_task_done`). All five → the group gets the ring's tick.
- Own actions keep their time groups (ASR, ISHA, EVENING); the prayers are no longer rows in them, and a group left
  empty (MAGHRIB here) goes.
- The line under the list: "The five prayers don't count towards the 80%. Leave one and the day is missed." (now:
  "Fajr, Dhuhr, Asr, Maghrib and Isha are built in.")
- On excused days the group reads "Remember Allaah" and has no count.
- After the close, a missed day for prayers: "Today didn't count · Asr wasn't ticked."

The sketch is /dev/today redrawn in the browser by a screenshot script, in Today's own styles; nothing in the repo
draws it, and the real Today isn't touched.

## 5. The database update (`20270223011000_prayers_apart.sql`)

- `space_settings`: `prayers_compulsory boolean not null default true`, `prayers_apart_from date`, and the trigger that
  refuses changing a start date that has come.
- `day_results`: `prayers_due smallint`, `prayers_done smallint` (nullable; null = old rule).
- `private.prayers_apart_judge` (above), and `private.prayers_apart_on(space, day)`.
- Patched from the live body, each refusing to apply if the body has changed: `close_member_day`, `missed_reason`
  (`prayer`), `my_day` (a `prayers` block: due, done, the five with names, `apart`), `family_must_left` (own only),
  `family_space` and the buddy read (the count after the close), `missed_day_page` (which prayers for the member, the
  count for others), `missed_days_for_admin`, `queue_due_notifications` (last call, nudge, morning plan, the day-before
  notice), `slept_off_day`, `my_weekly_story`, `set_salah_must`.
- **Its undo** (`scripts/oneoff/2027-01-prayers-apart-undo.sql`): every patched function back to main's body and grants,
  the judge and trigger dropped, the two columns on `day_results` and two on `space_settings` dropped. Days closed under
  the new rule keep their stored status (nothing is recounted); the undo's header says so, and a recount is one call per
  day if Muheez wants it. Proven like `undo-monday.sql`: function, grant, policy and trigger inventories identical to main
  after the undo, and 0 differences after apply/undo/apply.
- **Tests** (`supabase/tests/database/prayers_apart.test.sql`): every row of the status order and the edge-day table;
  a day before the start closed again after the start comes (old rule); a late prayer tick turning a missed day round;
  Undo; a blocked day; excused days (prayers unticked, own met → met; and family's read shows no prayer count); the
  first prayer day; the MUST switch refused; the start date trigger; `prayers_compulsory = false`.
- **Pretend day:** new kinds `pa_prayer_left` (own 100%, Asr unticked → missed, `prayer`), `pa_own_under` (five
  prayers, own 70% → missed, `under`), `pa_only_prayers` (no own actions, all five → perfect), `pa_only_prayers_short`
  (four → missed), `pa_excused` (prayers unticked, own met → met, family sees nothing), `pa_first_day` (prayers
  unticked, own met → met), `pa_before_start` (old rule), `pa_late_tick` (Asr ticked late → met), each guarded by
  `pg_temp.prayers_apart_in()` so main without the update skips them.

## Questions for the Reviewer

1. No own actions and all five ticked: `perfect` (as today, +20 XP, 3 coins) or `met`? I'd keep `perfect`.
2. Isha after the lock: (c), leave it until it matters?
3. Family seeing prayer counts only after the close (to keep excused days private): right?

## Changes after the Reviewer (#830, 27 Dec 16:45 to 16:58)

These replace anything above that says otherwise.

- **Date and number.** First counts on **Friday 1 January 2027** (release Thursday 31 December, 23:10). The update is
  `20270222997500`; the longer excused days are `20270222997600`. The date setting stays empty until the Reviewer sets
  it. With it empty, every close and every screen is exactly as now, and a test proves it.
- **Nobody else ever sees that a day was missed for a prayer.** Family, buddy and the leaderboard see "Missed", as for
  any other reason, during the day and after the close. Admins get the same words as for a MUST left undone, with no
  count: `missed_reason` is `must` for anyone but the member, who alone sees `prayer` and which prayers. The table rows
  in section 1 that showed a count to others are withdrawn.
- **Where the prayer numbers live.** Not on `day_results`, which family and admins can read. A table of their own,
  `private.day_prayers (space_id, user_id, day, due, done, left text[])`, with no grants; the member reads it only
  through `my_day`, `missed_day_page`, `slept_off_day` and `export_my_data`. Tests read it directly as family, buddy, admin
  and owner (refused) and through every reader. `day_results` keeps its columns as they are; from the start date
  `tasks_total`, `tasks_done` and `pct` are own actions only.
- **A day with no own action and no prayer due** (excused days with every own action set aside, or with none): `no_tasks`
  would stand out beside her other days. It closes as **`met`**, with the counts stored as 0 of 0 (+10 XP and +1 coin,
  the streak goes on), as an excused sister ticking "Remember Allaah" gets today. Every reader that others can see
  shows status only for that day (family strip, buddy, admin missed days, leaderboard, week, share cards): a test for
  each, comparing it with an ordinary `met` day.
- **"On track"** (family strip, buddy card) goes by own actions only and never hints that a prayer is open.
- **The header** says both to the member: "2 to go · 3 prayers".
- **Excused days and others.** As above, plus: the "Remember Allaah" group shows no count, and an excused day closes
  exactly like any other day for every reader but her own.
- **Offline ticks.** A prayer ticked offline before the lock turns the day round when it arrives (`set_task_done` with
  `p_phone_now` before the lock). In the tests.
- **The first day's notice** goes out the evening before too (Fajr is the first thing it judges), and that morning.
- **The missed-day page, when a prayer was left** (member only; Muheez approves the words in the pictures):
  "Asr wasn't ticked, so this day is missed." Under what's owed: "This is for our agreement with each other. It
  doesn't make up for a missed Salah: that's between you and Allaah." No other religious words.
- **Isha after the lock:** left until a member there joins; a line goes in the runbook.
- **The sketch:** the five prayers on a soft shade, not outlined boxes; each a tap target of at least 44 px, read out as
  "Asr, 4:19pm, not ticked"; pictures at 320 (with "Maghrib" clear of its edges), 390 and 1280, Dawn and Dusk, and once
  with larger text.

### The pieces
1. **Branch 1, the database** (on #908's head, `20270222997500`): the judge, the start date, the close, `my_day`, the
   missed-day reads, last call and nudge, excused days, the first day, late and offline ticks, the undo, pgTAP, the
   pretend-day kinds.
2. **Branch 2, the screens:** Today's prayers row, the ring and "N more", the header, the missed-day page.
3. **Then** share cards, month recap, the coach's sentence, My progress, and Claude 4's words for the website, Terms,
   How it works, Welcome and Our rules.
4. **Longer excused days** (`20270222997600`), straight after: a longer choice for after giving birth, its most days one
   setting in the database (Muheez gives the number); a private reminder on the last day, to the member only ("Your
   excused days end tomorrow. Extend them or carry on"), with nothing on a locked screen that says what they are;
   extending without ending first; and, once, putting the end back over days that have just closed, which close again.
   No admin sees why. The same per-reader tests.
