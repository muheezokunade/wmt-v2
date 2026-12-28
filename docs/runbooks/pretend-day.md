# Pretend day

One full made-up day on the release's own database, before every release (Reviewer, #830, 27 Dec 06:34). If one check is
wrong, nothing goes out.

- **Run it:** `bash scripts/pretend-day/run.sh [database-url]` on a local or disposable database with the release's
  migrations applied (by default, the local Supabase stack), or by hand from Actions › Pretend day. It never runs on a
  push. About 3 seconds of database time; the workflow is a few minutes with the stack.
- **Prove it finds faults:** `PRETEND_NO_SKIPS=1` checks every kind, even one whose feature isn't in the release. On main
  before today's fixes it fails 16 checks, all in those fixes.
- **What it does:** one made-up member of each kind (ordinary, and the buddy of one who misses; misses, with a buddy;
  the prayers' first day; some actions paused; every action paused; fully paused; ended as a mistake; returning from a
  pause; excused days; no buddy; solo with no buddy; two solo buddies outside any family; pays no fee; solo and pays no
  fee; the fee's last day; a missed MUST at 90%; late ticks within 2 hours; a tick still on the phone that
  arrives the next morning; a tick switched off and back; fee due; new today) goes through Wed 13 Jan 2027 in Lagos:
  4:30am, the 7am sweep, an admin ending a pause, ticks at noon through `set_task_done`, the 8:30pm and 10:15pm sweeps,
  the 11pm close as the Worker runs it, and the next day at 7am, 8am, 9am and 9:05am (notes due, ticking paused,
  a note sent, ticking back).
- **What it checks:** what each one sees on Today, which ticks were refused, how the day closed, what they owe, their
  streak and what they were told. The answers are the `want` table at the bottom of `day.sql`, written from the rules,
  with the rule beside each one in plain words.
- **Skips:** a kind whose feature isn't in the release says `# SKIP` and why. Monday's update brings three: the solo kinds
  skip without SOLO (`920000`), the no-fee kinds without NO-FEE (`930000`), and the fee's last day without FEE-DEADLINE
  (`940000`). With FEE-DEADLINE, `fee_due` is told "Ticking is paused" once on its first day, not "still paused" (that's for
  later days). Monday's kinds are set up through the update's own calls: `set_member_solo` and `pair_buddies` by an admin,
  `set_fee_free` by the owner. Add a kind's answers in the same change as its feature.
- **What Monday's kinds catch** (27 Dec): on main with `PRETEND_NO_SKIPS=1`, without the features, 11 checks fail: the
  fee's last day closes missed; no fee and solo-and-no-fee are blocked, told "Ticking is paused" and missed; solo buddies
  see nothing of each other and no buddy's note is owed. With a buddy card that names a family and no day, both solo
  buddies' checks fail; with "still paused" on the first day, `fee_due` fails. Solo with no buddy passes on main too: it
  checks that SOLO leaves a missed day asking for their own two only.
- **Safe:** one transaction, rolled back. Made-up ids only.

## The pretend New Year (CHANGEOVER, Reviewer #830 27 Dec 20:26)
`PRETEND_FILE=changeover scripts/pretend-day/run.sh` (or "run: changeover" on the workflow) runs 30 December to 2 January
under both rules, in one transaction, on a throwaway database where the "wmt" group has no members:
- **The night itself:** PRAYERS-APART asleep; the date is set at 18:30 Lagos with `prayers-apart-date.sql`, cleared with its
  way back, and set again; the evening notice goes at 19:00 with `prayers-apart-eve.sql`.
- **Members in Lagos, London, Toronto and Auckland:** each 31st closes by the old rule and each 1st by the new one, by the
  member's own date. Auckland's 31st closes before the date is set.
- **The awkward days:** ticks for the 31st arriving after midnight and after the 1st has closed, I slept off on the 1st,
  yesterday's app ticking on the 1st, a new joiner whose first day is the 1st, a pause ending on the 31st, excused days
  across both, and a day blocked by a voice note owed from the 30th.
- **The answers:** each day's answer is worked out in the script by its own arithmetic from the plan (`pg_temp.should`),
  never by the functions it checks, and printed beside what the database says.
