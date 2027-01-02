# Backups and restore (F-09)

01 Engineering Design 11 asks for these:
- a scheduled `pg_dump`, encrypted, kept in R2 for 30 days
- a restore test every Sunday (weekly since AP-05)

Supabase Free has no automatic backups, so this is the only copy. It must work before any real member uses v2.

## What runs

| When | What | Where |
| --- | --- | --- |
| Every night, 02:30 UTC | Dump staging, encrypt with age, upload | `wmt-v2-backups/staging/<time>.tar.gz.age` |
| 02:30, 08:30, 14:30 and 20:30 UTC | The same for production, **only when** the repo variable `BACKUPS_PRODUCTION_ENABLED` is `true` | `wmt-v2-backups/production/…` |
| First Sunday, 04:00 UTC | Download the newest staging backup, decrypt it, restore it into a scratch database, run the pgTAP tests | GitHub Actions, "Backups" |
| Every pull request that touches migrations or backups | Dump staging, restore it, run the tests. **Nothing is uploaded.** | GitHub Actions, "Dry run" |

Each backup is a `tar.gz` made with Supabase's own CLI. It holds:
- `roles.sql`
- `schema.sql`
- `data.sql` (with `COPY`)
- `app-data.sql`: the app's own tables, for PR dry runs
- `auth-triggers.sql`: our triggers on Supabase Auth's tables, such as the profile made at sign-up. The schema dump leaves the auth schema out, so without this a restored project would stop making profiles.
- `cron-jobs.sql`: the pg_cron schedules, such as the day engine closing due days every 15 minutes (D-03). The schema dump has the extension but not its jobs, so without this a restored project would stop closing days.
- `manifest.txt`: the time, the project, the git commit and the migrations

The `tar.gz` is encrypted to one age public key, then uploaded.

## One-time setup (Muheez)

1. **Make the key pair** on your own computer, not in chat or CI. Install age with `brew install age`, then run:
   ```bash
   age-keygen -o wmt-backups.key
   ```
   The command prints the public key (`age1…`).
2. **Save `wmt-backups.key` in the password manager.** Without it, no backup can ever be read. Then delete the file from the computer.
3. **In GitHub, add these at the repository level:**
   - **variable** `BACKUP_AGE_RECIPIENT`: the public key (`age1…`)
   - **secret** `BACKUP_AGE_IDENTITY`: the whole content of `wmt-backups.key`. Only the weekly restore test uses it.
4. **In Cloudflare R2, on `wmt-v2-backups`:** add a lifecycle rule, "Delete objects 30 days after upload". CI never deletes backups.
5. **Production:** when production holds real members, set the repo variable `BACKUPS_PRODUCTION_ENABLED` to `true`.

`R2_BACKUPS_ACCESS_KEY_ID` and `R2_BACKUPS_SECRET_ACCESS_KEY` are already set (1 Dec). Their token should reach `wmt-v2-backups` only.

## Restore by hand (if a project is lost)

1. **Get the backup.** Pick it in Cloudflare R2 → `wmt-v2-backups` and download it.
2. **Decrypt and unpack it:**
   ```bash
   age -d -i wmt-backups.key 2026-12-01T0230Z.tar.gz.age | tar -xzf -
   ```
3. **Check the manifest:** `manifest.txt` shows the time and the migrations.
4. **Turn off automatic API access first.** In the new project, switch off "automatic API access" (Data API settings), as on staging and production. Otherwise new tables are handed to `anon`, and the restored database would grant more than the original did.
5. **Restore into a fresh Supabase project:** get its connection string from the dashboard (Connect → Session pooler), then run:
   ```bash
   psql "$NEW_DB_URL" --single-transaction --variable ON_ERROR_STOP=1 \
     --file roles.sql --file schema.sql --file auth-triggers.sql \
     --command 'SET session_replication_role = replica' --file data.sql
   ```
   If `roles.sql` stops at `permission denied for parameter …`, delete that `ALTER ROLE … SET …` line and run it again. A hosted project's `postgres` user may not set some role parameters.
   Then bring back the scheduled jobs: `psql "$NEW_DB_URL" --variable ON_ERROR_STOP=1 --file cron-jobs.sql` (skip it if the file is empty).
6. **Verify before switching traffic.** Keep writes, outbound messages and payment jobs paused. Check the timestamp, backup age and source project. Compare table counts, coin ledger totals per member, balances and current and best streaks against the archive, then check foreign keys and cron schedules as described below. Verify Auth, SMTP, redirect URLs, Worker bindings and file access separately. Stop on any mismatch. Keep the previous project and connection settings available for rollback.
7. **Point the app at it with Muheez’s approval:** set the new project ref in the GitHub environment (`SUPABASE_PROJECT_REF`), then re-run the deploys.
8. **Smoke test** with an approved test identity before reopening writes. Check Today, balances, streaks and the next job heartbeat. If checks fail, keep writes paused and revert the connection settings. Reconcile any gap since the snapshot before resuming jobs.

## Timed staging drill (F-08)

1. Confirm staging is synthetic and healthy. Use **Actions → Backups → Run workflow** on the revision matching staging. Select `staging-drill` and `staging`. Use a standard GitHub-hosted Ubuntu runner. No hosted project, R2 upload, production credentials or live messages are needed.
2. Open **Dry run → Dump staging**. The normal backup script takes roles, schema, full data, app data, Auth triggers and cron schedules. Migration versions must be stable across the dump. The job packs a private runner-local archive, unpacks it into another directory and checks every file against the source. No archive is published.
3. Open **Archive and verify full staging recovery**. The job starts a clean local Supabase stack with PostgreSQL 17, imports the full dump including Auth in one transaction and replays the jobs. It applies no pending app migrations. Before any sign-in, `drill.py` reads the original COPY sections of data.sql. These capture the source at the dump snapshot, avoiding a second read of a changing database. Each MATCH line shows table, source count and restored count. Check the ledger and member balances independently, plus current and best streaks per Space and member. A missing managed table is acceptable only for an empty COPY section. Require zero orphaned references.
4. Require the restored QA identity to sign in on loopback. Run all pgTAP files on that copy. When the staging schedule override is present, only the test phase resets schedules to the migrations’ values. Check **Result: PASS** and the scratch teardown line. A red suite is a failed gate even if the counts match. The disposable VM and all local archive files expire with the job.
5. Record the run URL, snapshot time, counts and three durations on #261 and #27. Backup seconds include dumping and packing. Recovery to Auth starts at unpack and includes startup and verification. Recovery through pgTAP adds the suite. The overall timer includes backup and cleanup. These measurements exclude the Actions queue, remote download, file recovery, secrets, DNS and traffic cutover. For the separate encrypted R2 path use the next section.

For January, rehearse first on synthetic staging. In an incident use **Restore by hand** above with the last good encrypted production archive and an approved isolated destination. Never put live data on staging or run the QA password change against production. For a private comparison on an isolated local recovery copy listening at 127.0.0.1:54322, run `python3 scripts/backup/drill.py /secure/path/to/unpacked-backup` before permitting writes. This command reads only the local copy and the archive. Keep its output private. Record actual archive age and time to reopen traffic separately. The staging evidence is on [#261](https://github.com/muheezokunade/wmt-v2/issues/261).

## Recovery drill

Run Backups with `restore-test` and `staging`. The weekly job uses the same path.
The timer starts before R2 lookup and includes download, decryption, checkout, stack
startup, full `data.sql` import, cron replay and local sign-in. Read the elapsed
seconds in the log. Record the run link, backup age and elapsed time after success.
The pgTAP suite runs separately from the manifest's commit. If that commit is
missing, stop and investigate. A PR dry run instead loads app data and applies pending migrations.

**A run started by hand saves one project: the one chosen in `target`** (staging unless changed). The list of runs and the
run's notice name it ("Saved production: production/…"), and a run that saved nothing fails.

**"This backup is N update(s) behind its tests"** means it was saved after a merge and before that merge's updates were
released. The tests of those updates then fail, so the run is red, and the restore itself can still be right. Make a new
backup after the release and run the test again.

Before anyone signs in, the restore is compared with the backup itself: the rows in every table, every member's
coins, current and best streaks, coin ledger totals, the scheduled jobs, and every reference between tables. Any
difference fails the run. For production the log says only whether they match. It never gives a number or a
row, because this repo's logs are public. A failed run names the table, not the member.

The drill requires a compatible local Auth schema. It rotates a synthetic QA
password only in the disposable copy and checks the local Auth token belongs to
the restored profile. Missing staging schema or QA identity fails the drill.
An empty pre-launch production project produces a warning and proves no recovery.

**Measured, 26 to 30 December 2026.** Fifteen production backups in a row succeeded. The usual gap was 6.4 hours and
the longest was 10 hours, because GitHub starts scheduled runs late. So the most that could be lost today is about
10 hours, not 6. The last timed production restores took 54 and 56 seconds (15 and 19 December), before members
arrived; run it again for a figure with real data.

A six-hour schedule cannot guarantee a 15-minute recovery point. Check the time
of the last successful snapshot. After the planned Pro transfer, daily snapshots
provide another copy. Point-in-time recovery is outside this drill.

## What a backup does not hold

- **Voice notes and proofs.** They live in R2 (`wmt-v2-files`, `wmt-v2-files-staging`), not in the database.
- **Supabase dashboard settings:** auth providers, SMTP and API keys. The code email settings are in `supabase/auth.json` and re-applied by CI.

## Staging drill on 13 December 2026

[Staging archive at 11f043c](https://github.com/muheezokunade/wmt-v2/actions/runs/49109535029/job/151065881242)
took **55 seconds** from starting the R2 lookup through a successful loopback QA login.
The disposable stack contained 56 users, 57 identities, 56 profiles, one Space,
53 memberships, 31 file metadata rows and 10 cron jobs. This excludes traffic
cutover, external file recovery and the subsequent test suite. It measures neither
production recovery nor the age of the last committed transaction.

The archived suite initially failed 1 of 1,071 checks. Legacy test 44 counted
unrelated subscription cancellations. For the exact affected file digest only,
the drill applies the fixture-scoped assertions from main (3e125f3) to the local
test copy. No tests are skipped. Managed Auth and Storage COPY sections that have
no rows or only NULL in an unavailable field can be adapted. Any unsupported
populated field stops the restore. Use a compatible stack before retrying.
