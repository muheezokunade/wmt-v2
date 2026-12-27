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
  pause; excused days; no buddy; solo; a missed MUST at 90%; late ticks within 2 hours; a tick still on the phone that
  arrives the next morning; a tick switched off and back; fee due; new today) goes through Wed 13 Jan 2027 in Lagos:
  4:30am, the 7am sweep, an admin ending a pause, ticks at noon through `set_task_done`, the 8:30pm and 10:15pm sweeps,
  the 11pm close as the Worker runs it, and the next day at 7am, 8am, 9am and 9:05am (notes due, ticking paused,
  a note sent, ticking back).
- **What it checks:** what each one sees on Today, which ticks were refused, how the day closed, what they owe, their
  streak and what they were told. The answers are the `want` table at the bottom of `day.sql`, written from the rules,
  with the rule beside each one in plain words.
- **Skips:** a kind whose feature isn't in the release says `# SKIP` and why (solo until Monday's update; late ticks
  until SYNC-LATER). Add a kind's answers in the same change as its feature.
- **Safe:** one transaction, rolled back. Made-up ids only.
