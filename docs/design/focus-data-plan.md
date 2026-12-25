# Focus, all four parts: one data plan (Claude 4, 25 Dec)

For the Reviewer. No code until it's agreed. It's one design, so part 4 doesn't undo part 1. Built in order: part 1 `c4-focus-night` (8 Jan), part 2 `c4-focus-challenges` and part 3 `c4-quran-plan` (15 Jan), part 4 `c4-ramadan` (29 Jan).

## The one idea: a *reading*
Each part is the same thing: a stretch of the Qur'an, on some days, alone or with others, with a share for each day.
- Nightly recitation (As-Sajdah, Al-Mulk), Friday's Al-Kahf, Al-Baqarah in 7 days, a page a day, Juz Amma in 30 days, finishing by a date or "This Ramadan", the family khatm of 30 juz, and the last ten nights are all readings.
- They differ only in their span, their days, who reads, and whether they move her khatm place.

## Tables (three new, one reference)
| Table | What it holds | Who can read it |
|---|---|---|
| `public.quran_readings` | One reading: `space_id`, `owner_id` (null for a family's), `family_id` (family khatm only), `kind` (`night`, `kahf`, `challenge`, `plan`, `family_khatm`, `last_ten`), `from_ayah` and `to_ayah` as ayah numbers 1 to 6236, `starts_on`, `ends_on` (null = every week or night, as for Al-Mulk), `ramadan_year` (for "This Ramadan", `last_ten` and a family khatm: the hijri year, never a copied date; their days come from `ramadan_periods` each time, so a start moved by the moon moves them too), `days` (null = every day; Friday for Al-Kahf), `split_by_prayer` (plan only), `moves_khatm` (true only for `plan`), `action_series` (the daily action it ticks), `ended_at` | The owner. Family members see a family khatm through one function (below) |
| `public.quran_reading_people` | Who reads a shared reading: `reading_id`, `user_id`, `joined_on`, `left_on`, and for a family khatm the juz she took (`from_ayah`, `to_ayah`) | Herself. Others only through the finished-only function |
| `public.quran_reading_marks` | Her progress: `reading_id`, `user_id`, `day`, `upto_ayah` (how far she has read in it), `read_at` (the time, for the timeline), `via` (`reader` or `logged`) | Herself |
| `private.quran_ayahs` | Reference: ayah number → surah, ayah, page, juz, hizb. It's made by a script from the structural metadata the app already ships (`quranFocusMetadata.ts`), never typed, with a test that both agree | Functions only |
| `private.ramadan_periods` | Already there (1448 to 1452). The countdown, "This Ramadan", the last ten nights and the family khatm read it by year, so an admin's one-day change after a plan is made moves them all (tested) | Functions only |

The existing tables are untouched:
- `quran_profiles` keeps the reader's place, bookmarks and the khatm page.
- `quran_reading_days` keeps pages logged per day.
- `quran_focus_sessions` keeps a timed session.

A reading only adds to them. Pages read through a reading are logged, as now.

## Questions answered (Reviewer, 22:26)
- **A family khatm's juz is *taken*,** and freed after 3 days with nothing read; her excused days don't count towards the 3. Nobody is told why it was or wasn't freed. Only she sees "This juz is open again" the next time she opens it, with what she had read kept, so she can take it back.
- **A buddy sees "Finished today" for the other, and nothing in its place when it isn't:** no grey tick, no "waiting", no count that gives it away.
- **"This Ramadan" starts on 1 Ramadan,** with "Start today" beside it. A plan made during Ramadan starts that day. Reading before it starts is logged as pages, as now.
- **Leaving a family during a family khatm:** juz already finished stay finished, with her name; her unfinished juz is freed; and she no longer sees the reading (`quran_reading_people.left_on`, checked in `quran_family_khatm`).

## Computed, never stored
- **Today's share:** what's left divided by the counting days left. `private.reading_share(reading, user, day)` returns `from_ayah` and `to_ayah` for today.
  - **Split by prayer** cuts it into five at page ends (after Fajr … after Isha). Today shows "Today: 4 pages" with each slice under its prayer.
- **Tonight's timeline:**
  - done (with `read_at`);
  - next (with "Start As-Sajdah", or "Continue at ayah 13" from `upto_ayah`);
  - later.
- **"Day 4 of 7":** calendar days since `starts_on`, in a capsule. It's never a streak: a day missed is just a day with less read. Nothing goes back to zero, and there are no hasanat and no reward words.
- **The family khatm:** `quran_family_khatm(reading)` returns each juz as *finished by [name]* or *being read*, plus the count finished. It never names someone who hasn't finished, and never says who took an unfinished juz.

## The rules (c434), and where each is kept
- **Al-Kahf and Al-Mulk never move the khatm place**, by any of the three ways in:
  1. A reading: only `kind = 'plan'` may have `moves_khatm`, and a check refuses it on any other kind.
  2. Pages logged through a reading: `private.mark_reading(reading, upto_ayah)` writes `quran_reading_days.pages` only for a `plan`; a night, Al-Kahf or a challenge adds its pages to a new column, `quran_reading_days.other_pages`, which `public.my_quran_progress` (the khatm place and "pages this month") doesn't add in.
  3. Pages logged by hand ("Log pages read elsewhere"): unchanged, they move the khatm as now, because she says they're from her khatm.
  Tested for each kind: a night's, Al-Kahf's and a challenge's marks leave `my_quran_progress` (khatm page and pages this month) as they were.
- **Excused days wait, and nobody is told:** her excused days don't count as counting days in her own share (`is_excused`, as Today uses). A shared reading's view shows nothing about it, and a challenge's end date doesn't move for others.
- **Families see who has finished, never who hasn't:** only through `quran_family_khatm`, which is tested like `excused_private`.
- **The text, translation, tafsir and audio come only from the source,** as the reader already does. Readings store ayah numbers, never words. Nobody types an ayah, and no AI explains one.
- **Photos are placeholders, with no living things,** until Muheez gives licensed originals.

## Ticking the action
- A reading may name one daily action (`action_series`), as the reader's `reader_action_series` does now.
- Finishing today's share ticks it through the normal tick (`task_days`), so the lock, I slept off and the close treat it like any tick.
- Al-Kahf ticks only on Fridays. The last ten nights tick only on those nights.

## What each part adds
| Part | Kinds used | Screens |
|---|---|---|
| 1 Night | `night`, `kahf` | Tonight's timeline, one ayah at a time (the reader in verse mode), the finish page, Friday's Al-Kahf |
| 2 Challenges | `challenge` (alone, buddy, family), with `quran_reading_people` | Choose a challenge, "Day 4 of 7", "Say salaam" to a buddy (the existing nudge), finished together |
| 3 Plan | `plan`, `split_by_prayer` | "Finish by…" or "This Ramadan", today's share on Today, moving the khatm place |
| 4 Ramadan | `family_khatm`, `last_ten`, `ramadan_periods` | The countdown, the 30 juz with who has finished each, the last ten nights |

## Safety and size
- RLS: own rows only; security-definer functions for anything shared; nothing for admins.
- Her data download gets the three new tables, and deleting her account deletes them (`on delete cascade` from `memberships`, as `quran_profiles` does).
- Size: about one mark per member per reading per day. With 1,000 members and three readings each, that's about 90,000 rows a month. **Nothing is pruned:** what someone has read is theirs.
- Each part gets pgTAP and race tests (two phones marking the same day, two family members taking the same juz), plus pictures in Dawn and Dusk at 360, 390 and 1440.

