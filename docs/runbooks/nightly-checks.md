# Nightly checks (AP-05)

`.github/workflows/nightly-checks.yml` runs at 02:23 Lagos, and from **Actions → Nightly checks → Run workflow** whenever you like. It only reads staging. When a job fails, the run goes red and AP-06 (#280) opens or updates one issue for it.

| Job | Fails when | What to do |
|---|---|---|
| Migration drift (staging) | A migration on main isn't on staging (more than 3 hours after it merged), or staging has one the repository doesn't | Open the last deploy run's "Apply migrations" job. A migration that only staging has was applied by hand, so find out who applied it and add it to the repository, or undo it. |
| Backup age (staging) | The newest staging backup is over 36 hours old, or there is none | Open the latest Backups run. If there's no run, GitHub dropped the schedule, so run Backups by hand. See [backups.md](backups.md). |
| Dependency audit | A high or critical advisory in a runtime dependency | `npm audit --omit=dev`, then upgrade in a PR. |
| Schedule freshness | Backups, File retention or Account deletion hasn't succeeded in 36 hours | Run it by hand from Actions, then look at why the last runs failed or never started. |

The restore test in Backups now runs every Sunday.

GitHub runs this repository's scheduled workflows hours late and drops some of them (#27, 13 Dec). So a schedule is never the only alarm:
- UptimeRobot checks every 5 minutes ([uptime.md](uptime.md)).
- The freshness job above catches a daily job that stopped running.
