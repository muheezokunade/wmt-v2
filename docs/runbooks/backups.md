# Backups and restore (F-09)

01 Engineering Design 11 asks for these:
- a scheduled `pg_dump`, encrypted, kept in R2 for 30 days
- a restore test on the first Sunday of every month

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
   - **secret** `BACKUP_AGE_IDENTITY`: the whole content of `wmt-backups.key`. Only the monthly restore test uses it.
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
6. **Point the app at it:** set the new project ref in the GitHub environment (`SUPABASE_PROJECT_REF`), then re-run the deploys.
7. **Practise first:** try it on a scratch project with `scripts/backup/restore-test.sh <folder>`. It does steps 4–5 on a local scratch database and runs the tests.

## Recovery drill

Run Backups with `restore-test` and `staging`. The monthly job uses the same path.
The timer starts before R2 lookup and includes download, decryption, checkout, stack
startup, full `data.sql` import, cron replay and local sign-in. Read the elapsed
seconds in the log. Record the run link, backup age and elapsed time after success.
The pgTAP suite runs separately from the manifest's commit. If that commit is
missing, stop and investigate. A PR dry run instead loads app data and applies pending migrations.

The drill requires a compatible local Auth schema. It rotates a synthetic QA
password only in the disposable copy and checks the local Auth token belongs to
the restored profile. Missing staging schema or QA identity fails the drill.
An empty pre-launch production project produces a warning and proves no recovery.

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
