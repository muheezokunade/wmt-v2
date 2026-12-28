# Goal Simulator and the Qur'an module: architectural assessment

**28 December 2026. Read before anything is built.** Checked on `main` at `ff43782a`, and on the drafts #919 (tonight's recitation), #923 (challenges), #931 (a plan to finish the Qur'an) and #980 (questions that come back).

## In short

- **One engine can serve both.** Nothing in the Qur'an module needs a second one. Its live code has almost no projection sums to replace: it records and adds up, but doesn't look ahead.
- **Reading is ready.** Pages are saved per day as real numbers, so reading projections, khatm dates and working back from a date need no database update.
- **Working back from a date already exists**, built and switched off, in the plan to finish the Qur'an (#931). It should stay the one place where a member commits to a date. The simulator explores, then hands over to it.
- **Memorisation isn't ready.** What someone has memorised is saved as free text and their own count. We can't yet say truthfully which surahs or ajza they have. That needs a small database update.
- **Revision grows a lot, and nobody is told.** With the app's own intervals, one new portion every day means about 15 revisions a day after a year. This is the most useful new thing the simulator can show.
- **Listening and understanding aren't recorded at all.** Neither is age.

## 1. What already exists

| Part | State | What it holds | What it lacks |
|---|---|---|---|
| Reading tracker | Live | Pages for each day (`quran_reading_days`), and the member's khatm place | Typing in a day's total replaces that day's number |
| Monthly page goal | Live | One number (`quran_profiles.monthly_goal`), compared with the month's pages | Separate from WMT goals: neither knows about the other |
| Reading linked to a daily action | Live | One action that a finished reading ticks (`reader_action_series`) | Only one action |
| Memorisation records | Live | Portion, amount, unit, day and how firm it felt (`quran_hifdh_logs`) | Portion and unit are free text. The total covers only the current focus. Logging the same portion twice counts it twice |
| Revision schedule | Live | Each portion comes back after 1, 3, 7, 14, then every 30 days, while it feels firm (`revisionBank`) | Shows what's due now. Doesn't look ahead |
| Focus sessions | Live | Time, verses and pages of a session | Used only for that session |
| Circles | Live | Weekly page totals, and a checker's rating of a recitation | The rating isn't tied to a memorised portion |
| Challenges (#923) | Built, off | Spans cut into even days by the Mushaf's pages | Doesn't move the khatm place, and shouldn't |
| Plan to finish (#931) | Built, off | Pages a day to finish by a date, in 30 days, or this Ramadan. Splits them after the prayers. Shares out what's left when a day is missed | One plan at a time. Doesn't allow for missed days in advance |
| Ramadan dates (#919) | Built, off | Expected dates to 2031 | Only exists once #919 is live |
| Surah, page and juz tables | Live | 6,236 ayat, 604 pages and 30 ajza (`quranIndex.ts`, `quranFocusMetadata.ts`) | The juz starts are written in two places. I compared them: all 30 agree |

## 2. What can be reused as it is

1. **The page, surah and juz tables.** The only source for turning pages into surahs and ajza.
2. **Pages by day**, for a member's real reading pace.
3. **The khatm place** (`my_quran_progress`), as the starting point.
4. **The revision intervals** in `revisionBank`, run forward to show the revision to come.
5. **#931's running plan**, unchanged. The database stays the truth for a plan that has started.
6. **#919's Ramadan dates**, once live. Never a second copy.
7. **`practicePortion`**, which already understands "Al-Mulk 1-5".

## 3. What needs changing

1. **Memorisation needs real positions.** Add a first and last ayah to a memorised portion, optional, beside the text. Old entries stay as they are. Where `practicePortion` can read one, the member is asked to confirm it; nothing is filled in silently.
2. **Memorised is a set, not a sum.** Two entries for the same ayat count once.
3. **One sum for pages a day.** #931 has it twice, in the app (`pagesADay`) and in the database. The app's copy moves into the engine when #931 goes live. The database's stays. One shared table of cases tests both, so they can't drift apart.
4. **One juz list.** `quran.ts` uses the table in `quranFocusMetadata.ts`.
5. **One rule against counting twice.** The same reading can be in the page tracker, a daily action, a plan and a challenge. In Your Future Self it appears once, from the page tracker. An action about the Qur'an that isn't linked is asked about, not added.

## 4. What has to be built

1. The shared engine.
2. The Qur'an extension: reading first, then memorisation and revision.
3. The look ahead at revision.
4. Separate days for new memorisation and for revision.
5. Milestones by surah and juz.
6. The screens.

## 5. The ten points in the request

| | Asked for | Verdict |
|---|---|---|
| 1 | Reading from real history | **Ready.** Shown once there are at least 14 days of records; before that, from what they plan to read |
| 2 | Khatm date | **Ready**, from their khatm place and pace |
| 3 | Complete readings in a period | **Ready.** "About 1 and a half readings", never rounded up |
| 4 | Working back from a khatm date | **Exists in #931.** The simulator adds "what if I miss some days", then hands over |
| 5 | Memorisation from existing progress | **Needs the database update.** Until then, the member says where they are and it's labelled as theirs |
| 6 | Memorisation and revision days | **To build** |
| 7 | Surahs, ajza and the whole Mushaf | Reading: **ready.** Memorisation: after the update |
| 8 | Milestones by age | **To build, small.** They type their age to see it and it isn't saved. WMT holds no ages today and needn't start |
| 9 | Ramadan | **Mostly exists in #931 and #919.** The simulator shows Ramadan as a period, once those are live |
| 10 | Your Future Self | **With part 2**, using the rule against counting twice |

**About "verified" progress:** almost none of it is. It's what members log themselves. Only a circle checker's rating is someone else's word, and it isn't tied to a portion. So the screens say "what you've logged", never "verified".

## 6. Five activities, never mixed

| Activity | Counted in | Comes from today | Never means |
|---|---|---|---|
| Reading | Pages, finished readings | Page tracker | Memorised |
| Memorising | Ayat, pages, once each | Memorisation records | That it will stay |
| Revising | Portions and pages revised | Revision records | New memorisation |
| Listening | Minutes or sessions | Nothing yet, only a member's own goal | A page read |
| Understanding | Sessions | Nothing yet, only a member's own goal | Anything we could measure |

The engine refuses to add two of these together. No reward is counted or mentioned for any of them.

## 7. How revision grows

One new portion every day, every portion feeling firm, with the app's own intervals:

| After | New that day | Revisions due that day | If a portion is half a page |
|---|---|---|---|
| 30 days | 1 | 4 | 2 pages |
| 90 days | 1 | 6 | 3 pages |
| 180 days | 1 | 9 | 4.5 pages |
| 1 year | 1 | 15 | 7.5 pages |
| 2 years | 1 | 27 | 13.5 pages |
| 1,208 days, the whole Mushaf | 1 | 43 | 21.5 pages |

A portion that doesn't feel firm comes back sooner, so real numbers are higher. "Half a page a day" is true only if we also show this. The simulator should show new and revision together and offer revision-only days.

## 8. The engine

Plain functions in one folder, `src/lib/simulator/`. No network, no database, no clock of its own: today's date is passed in.

- **Core:** `opportunities(schedule, from, to, pauses)` counts the real days. `project(plan)`, `requiredFor(target)` and `finishDate(plan)` use it.
- **A plan** has an activity, an amount, a unit, a schedule, dates, how often it's kept, and what's already done.
- **An extension** adds four things for its own subject: its units and which may be added together, its upper limit, how to turn a total into things people recognise, and any extra load that grows with progress.
- **General goals** use the plain extension. **The Qur'an** has its own: 604 pages, 6,236 ayat, surahs and ajza, readings that begin again at page 1, memorising that stops at the end, and revision as the growing load.
- **The core never imports the Qur'an extension.** It loads only with a Qur'an simulation, so other pages carry none of it.

A challenge isn't simulated: its length is already fixed.

## 9. The updated roadmap

| Step | What | Database update | Needs first |
|---|---|---|---|
| **1a** | The engine and the general simulator, as in the first brief | None | Wednesday's release |
| **1b** | **Qur'an reading:** real pace, khatm date, readings in a period, working back from a date | None | 1a |
| **2a** | Memorisation with real positions, surah and juz milestones | Small, adds only | 1b. Building it switched off is approved (29 December); going live needs Muheez's yes |
| **2b** | Revision ahead, and memorise-only and revise-only days | Perhaps, for saving the days | 2a |
| **2c** | Your Future Self with the Qur'an in it, their own past pace for other goals, age milestones | None expected | 1b; memorisation joins after 2a |
| **3** | History, month review, the coach, sharing cards | Yes, planned later | 2c |

**Ramadan has its own clock.** It's expected around 8 February 2027, by the moon. #919, #923 and #931 go live in that order, each with Muheez's yes. For members to plan this Ramadan with it, they need to be live by the end of January. That doesn't depend on the simulator.

## 10. What stays as it is

- Every switch, and every release night. The simulator has its own switch, off.
- The simulator mustn't need #919, #923 or #931 to be live. "Make this my plan" shows only when the plan to finish is on. Otherwise it goes to the usual goal page.
- Nothing it does writes a page, a place, a memorised portion or a tick.
- Excused days stay private. No projection says or hints that a day was one.

## 11. Risks

| Risk | What we do |
|---|---|
| A few good days look like a promise | At least 14 days of records, a plain "at this pace", and "about" on every date |
| Pages typed in late or wrongly | Use what's recorded, say so, and link to where it can be corrected |
| Someone feels behind on the Qur'an | No red, no "behind". The comparison is with their own plan, never with other people |
| Revision numbers put people off | Shown with a way to carry it: smaller new portions, or revision days |
| The app's and the database's sums drift apart | One table of cases tests both |

## 12. Assumptions, easy to change

1. The plan to finish stays the only place to commit to a khatm date.
2. Age is typed each time and never saved.
3. 14 days of records before using someone's real pace.
4. Listening and understanding are only simulated from a member's own goal, in minutes or sessions.
