# SLOW-LIST: how long every database call takes as WMT grows

Times every public function a signed-in person may run (as a member and as the owner) and every scheduled job, on a
throwaway database with made-up people. Nothing reaches staging or production. From 11 January it runs before every
release that changes the database: a call over the line stops the release.

**The lines:** 1 s for a member's call, 3 s for an admin's or a job's run.

## Run it

```sh
# One run: every migration, then the given updates (a release still to come), MEMBERS made-up members.
scripts/perf/run.sh LABEL MEMBERS [UPDATE.sql ...]
# The usual six: main, main + the release's updates, and those + any later ones, at 100 and 1,000 members.
scripts/perf/all.sh RELEASE_DIR LATER_DIR
# The tables: the 20 slowest, faster-than-the-members growth, twice as slow after an update, and over the line.
python3 -I scripts/perf/report.py scripts/perf/out
```

- It starts its own Postgres in a temporary folder (needs `initdb`, `pg_ctl` and `psql`; as root it runs them as
  `nobody`). With `PERF_PSQL="psql -h HOST -p PORT -U postgres"` it uses that local server instead, in a database
  `perf_LABEL`, dropped at the end unless `PERF_KEEP=1`.
- About 7 minutes a run at 1,000 members, 1 at 100.
- `out/LABEL.csv`: each call's median of three runs, its slowest, its error if it stopped, and the SQL it ran.
  `out/` isn't committed.

## What's in it

| File | What it does |
|---|---|
| `run.sh`, `all.sh` | Build the database, seed it, time it, write the CSV |
| `cron-record.sql` | Keeps `cron.schedule`'s jobs in `cron.job` on a plain Postgres, so the jobs are timed too |
| `seed.sql` | `-v members=N` made-up members (each day's results written one member at a time, triggers on, as the close does): about nine to a family (a family holds 10), 1.5 saved places each, four monthly goals of five actions, the five prayers, 90 closed days with every tick, today half ticked, ten newcomers waiting for a family, January's season, Goal-Setting Night's registrations. The clock is Wednesday 20 January 2027, 21:00 Lagos |
| `time.sql` | Every public function a signed-in person may run, as the member and as the owner, and every job at 23:05. Three runs each, each rolled back, 120 s at most |
| `overrides.sql` | Real arguments for the calls that made-up ones can't get past (ticking, goals, family and pause changes, undo…) |
| `report.py` | The tables from the CSVs |
| `late-fast-compare.sql` | LATE-FAST's proof on a seeded copy: some ticks arrive late, then the Missed days page before and after `20270222997570`, compared whole and timed |

Arguments are made up from each argument's name and type (the member's own family, goal and action, today, this
month). A call they can't satisfy stops at a check and is timed only that far: its error is in the CSV. Add real
arguments for it in `overrides.sql`.

## Results

- [29 December 2026](results/2026-12-29-report.md): main `adde36c3`, Thursday's six (`8f3b7fe2`), and 998100, 998200,
  998300, 998500, 998700, 998800, 998900 (998400 and 998600 weren't on any branch yet). The full list with each slow
  step and its fix is on #830 (Claude 4, 29 Dec 16:12 Lagos). Over the line:
  - `missed_days_for_admin` (admin): 18 s at 100 members, over 120 s at 1,000. Fixed by LATE-FAST,
    `20270222997570` (0.59 s at 1,000).
  - `admin_members` (admin): 3.2 s at 1,000. ADMIN-FAST, after 11 January.
  - The `wmt-queue-notifications` job: 4.1 s at 1,000. TASKS-ON-FAST, after 11 January.
