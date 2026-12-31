#!/usr/bin/env bash
# F-09: dump one Supabase project (roles, schema, data) into a directory, the way Supabase's
# own "Backup and restore using the CLI" guide does. Needs a linked project (supabase link).
#
#   scripts/backup/dump.sh <out-dir>
set -euo pipefail
out="${1:?usage: dump.sh <out-dir>}"
mkdir -p "$out"

supabase db dump --linked --role-only -f "$out/roles.sql"
supabase db dump --linked -f "$out/schema.sql"
# DUMP_APP_DATA_ONLY=1 (the pull-request dry run): skip the full data dump. That run restores app-data.sql alone, and the
# full one doubled what each run read from staging (STAGING-DATA, #27, 23 Dec: about 1 GB a day, mostly these dry runs).
if [ -z "${DUMP_APP_DATA_ONLY:-}" ]; then
  supabase db dump --linked --data-only --use-copy -f "$out/data.sql"
fi
# The app's own data only (no Supabase Auth tables): what the scratch restore test loads, because
# a scratch database's Auth version may differ from the project's (data.sql is for real restores).
supabase db dump --linked --data-only --use-copy --schema public,private -f "$out/app-data.sql"

# Triggers we put on Supabase Auth's tables (the profile made at sign-up, F-05). The schema
# dump leaves the auth schema out, so without this a restored project would stop making
# profiles. Needs DB_URL (scripts/backup/db-url.sh sets it in GitHub Actions).
psql "${DB_URL:?DB_URL is needed to save our triggers on auth tables}" -At -v ON_ERROR_STOP=1 -c "
  select pg_get_triggerdef(t.oid) || ';'
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    join pg_proc p on p.oid = t.tgfoid
    join pg_namespace pn on pn.oid = p.pronamespace
   where n.nspname = 'auth' and not t.tgisinternal and pn.nspname in ('public', 'private')
   order by t.tgname" > "$out/auth-triggers.sql"
echo "Saved $(grep -c . "$out/auth-triggers.sql" || true) trigger(s) on auth tables."

# pg_cron schedules (D-03 closes due days every 15 minutes). The schema dump has the extension
# but not its jobs, so without this a restored project would stop closing days.
if [ "$(psql "$DB_URL" -At -c "select to_regclass('cron.job') is not null")" = "t" ]; then
  psql "$DB_URL" -At -v ON_ERROR_STOP=1 -c "
    select format('select cron.schedule(%L, %L, %L);', jobname, schedule, command)
      from cron.job order by jobid" > "$out/cron-jobs.sql"
else
  : > "$out/cron-jobs.sql"
fi
echo "Saved $(grep -c . "$out/cron-jobs.sql" || true) pg_cron job(s)."

# Only a note for the restore test, so a backup is never lost over it.
applied=$(psql "$DB_URL" -At -v ON_ERROR_STOP=1 -c "
  select string_agg(version, ' ' order by version) from supabase_migrations.schema_migrations") || {
  applied=''; echo '::warning::Could not read which updates this project has. The backup itself is not affected.'; }
{
  echo "created_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "project_ref=${PROJECT_REF:-unknown}"
  echo "git_sha=${GITHUB_SHA:-local}"
  # What this commit has, and what the project had been given when it was saved. A backup taken between a merge and its
  # release is behind, and the restore test says so (behind_by in restore-policy.sh).
  echo "migrations=$(ls supabase/migrations | sed 's/_.*//' | tr '\n' ' ')"
  echo "applied=$applied"
  for f in roles schema data app-data auth-triggers cron-jobs; do
    [ -f "$out/$f.sql" ] && echo "${f}_bytes=$(wc -c < "$out/$f.sql" | tr -d ' ')"
  done
} > "$out/manifest.txt"
cat "$out/manifest.txt"
