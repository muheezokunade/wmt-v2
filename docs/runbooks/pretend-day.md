# Pretend day

One full made-up day on the release's own database, before every release (Reviewer, #830, 27 Dec 06:34). If one check is
wrong, nothing goes out.

- **Run it:** `bash scripts/pretend-day/run.sh [database-url]` on a local or disposable database with the release's
  migrations applied (by default, the local Supabase stack). CI runs it in the Database gate, after pgTAP.
- **What it does:** one made-up member of each kind (ordinary; misses, with a buddy; the prayers' first day; some
  actions paused; every action paused; fully paused; excused days; no buddy; solo; late ticks; a tick switched off and
  back; fee due; new today) goes through Wed 13 Jan 2027 in Lagos: 4:30am, the 7am sweep, ticks at noon through
  `set_task_done`, the 8:30pm and 10:15pm sweeps, the 11pm close as the Worker runs it, and late ticks the next morning.
- **What it checks:** what each one sees on Today, which ticks were refused, how the day closed, what they owe, their
  streak and what they were told. The answers are the `want` table at the bottom of `day.sql`.
- **Skips:** a kind whose feature isn't in the release says `# SKIP` and why (solo until Monday's update; late ticks
  until SYNC-LATER). Add a kind's answers in the same change as its feature.
- **Safe:** one transaction, rolled back. Made-up ids only.
