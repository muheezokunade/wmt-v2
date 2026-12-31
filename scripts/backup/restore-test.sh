#!/usr/bin/env bash
# F-09: restore a dump (from dump.sh) into a scratch Supabase database on this machine and run
# the pgTAP suite against it. "A backup restores into a scratch project and tests pass."
#
#   scripts/backup/restore-test.sh <dump-dir>
#
# The scratch project is a fresh `supabase init` in a temporary folder, so none of this repo's
# migrations are applied: everything in it comes from the backup.
# PRs load application data. Archive drills load the full dump in an isolated local stack.
set -euo pipefail
dump="$(cd "${1:?usage: restore-test.sh <dump-dir>}" && pwd)"
repo="$(cd "$(dirname "$0")/../.." && pwd)"
scratch="$(mktemp -d)"
cleanup() {
  cd "$scratch" || exit 1
  if ! supabase stop --no-backup >/dev/null 2>&1; then
    echo 'Scratch teardown failed'
    exit 1
  fi
  cd "$repo"
  rm -rf "$scratch"
  echo 'Scratch stack and volumes removed.'
}
trap cleanup EXIT

cd "$scratch"
supabase init --force >/dev/null
# The same Postgres major version as the projects (supabase/config.toml).
sed -i.bak 's/^major_version = .*/major_version = 17/' supabase/config.toml
data=app-data
input="$dump/app-data.sql"
if [ -n "${ARCHIVE_TARGET:-}" ]; then
  data=data
  input="$scratch/data.sql"
  supabase start -x studio,realtime,imgproxy,edge-runtime,logflare,vector,supavisor,postgres-meta >/dev/null 2>&1 ||
    { echo 'Local Supabase startup failed'; exit 1; }
else
  supabase db start
fi

# supabase_admin is the local superuser: the roles dump sets role parameters (for example
# log_min_messages) and the data load needs session_replication_role, which postgres may not set.
DB_URL="postgresql://supabase_admin:postgres@127.0.0.1:54322/postgres"
if [ "$data" = data ]; then
  psql "$DB_URL" -XAt -v ON_ERROR_STOP=1 -c "
    select table_schema || '.' || table_name || '.' || column_name
    from information_schema.columns where table_schema in ('auth','storage')" > "$scratch/catalog"
  python3 "$repo/scripts/backup/archive.py" "$scratch/catalog" < "$dump/data.sql" > "$input"
fi
# Like the projects, the scratch database must not hand new tables to anon automatically (the
# dashboard's "automatic API access" is off on staging and production). Otherwise the restore
# would add grants the backed-up project never had, and the guard tests would rightly fail.
for owner in postgres supabase_admin; do
  for kind in tables sequences functions; do
    psql "$DB_URL" -q -c "alter default privileges for role $owner in schema public revoke all on $kind from anon, authenticated, service_role"
  done
done

psql "$DB_URL" --single-transaction --variable ON_ERROR_STOP=1 \
  --file "$dump/roles.sql" \
  --file "$dump/schema.sql" \
  --file "$dump/auth-triggers.sql" \
  --command 'SET session_replication_role = replica' \
  --variable VERBOSITY=verbose --file "$input" >"$scratch/import.log" 2>&1 || {
    # COPY diagnostics can include private data. Only expose the failing file/line.
    grep -Eo '[a-z-]+[.]sql:[0-9]+:' "$scratch/import.log" | tail -1 || true
    grep -Eo 'ERROR: +[A-Z0-9]{5}:' "$scratch/import.log" | tail -1 || true
    line=$(grep -Eo "/$data.sql:[0-9]+:" "$scratch/import.log" | tail -1 | cut -d: -f2 || true)
    if [[ "$line" =~ ^[0-9]+$ ]]; then
      head -n "$line" "$input" | tr -d '"' | grep -Eo '^COPY (auth|storage|public|private)[.][a-z_]+ ' | tail -1 || true
    fi
    echo "Restore failed in $data import"
    exit 1
  }

source "$repo/scripts/backup/restore-policy.sh"
if [ -n "${ARCHIVE_TARGET:-}" ]; then
  present=$(psql "$DB_URL" -XAt -v ON_ERROR_STOP=1 -c "select to_regclass('public.spaces') is not null")
  mode=$(restore_mode "$ARCHIVE_TARGET" "$present") || { echo 'Missing application schema'; exit 1; }
  if [ "$mode" = empty ]; then
    echo "::warning::empty project (pre-go-live). No application recovery verified."
    exit 0
  fi
fi

# The pg_cron jobs (older backups have none).
# Keep the restored schedules intact but prevent a scheduled write, during the drill's comparison and during the tests. A job that
# starts in the same second as a test holds its turn, and the test then counts nothing (28 Dec: #977's dry run failed
# d20_request_follows_item at 10:05:00, when wmt-queue-notifications was due).
if [ "$(psql "$DB_URL" -XAtc "select current_setting('cron.launch_active_jobs',true)")" = on ]; then
  psql "$DB_URL" -Xq -v ON_ERROR_STOP=1 -c 'alter system set cron.launch_active_jobs = off' -c 'select pg_reload_conf()' >/dev/null
fi
if [ -s "$dump/cron-jobs.sql" ]; then
  CRON_DB_URL="$DB_URL"
  # A PR dry run applies pending migrations as postgres; restore named jobs
  # under that same owner so rescheduling replaces, rather than duplicates, them.
  if [ -n "${APPLIED_MIGRATIONS_FILE:-}" ]; then
    CRON_DB_URL="postgresql://postgres:postgres@127.0.0.1:54322/postgres"
  fi
  psql "$CRON_DB_URL" -q -v ON_ERROR_STOP=1 -f "$dump/cron-jobs.sql" >/dev/null
  echo "Restored $(grep -c . "$dump/cron-jobs.sql") pg_cron job(s)."
  # Pull request dry run only: the dump comes from STAGING, whose jobs run on lighter schedules
  # (scripts/staging/light-cron.sql). Put the migrations' schedules and Job health ages back on
  # the copy, so the tests check the app and not staging's settings (15 Dec: #405's dry run
  # failed 10_day_engine test 48 on staging's hourly day closer). The monthly drill restores a
  # production backup exactly as it is.
  if [ -n "${APPLIED_MIGRATIONS_FILE:-}" ] && [ -f "$repo/scripts/staging/light-cron-undo.sql" ]; then
    psql "$DB_URL" -X -q -v target=staging -f "$repo/scripts/staging/light-cron-undo.sql" >/dev/null
    echo "Put the migrations' job schedules back on the copy (staging runs lighter ones)."
  fi
fi

if [ -n "${ARCHIVE_TARGET:-}" ]; then
  if [ "${FULL_DRILL:-}" = 1 ]; then [ "$ARCHIVE_TARGET" = staging ]; fi
  # Every table's rows, every member's coins and streaks, and every reference, against the backup itself.
  if log_is_counts_free "$ARCHIVE_TARGET"; then
    python3 "$repo/scripts/backup/drill.py" "$dump" --quiet
  else
    python3 "$repo/scripts/backup/drill.py" "$dump"
  fi
  bash "$repo/scripts/backup/check-auth.sh" "$ARCHIVE_TARGET"
  echo "Seconds from download start to restored database and Auth checks: $(( $(date +%s) - DRILL_START ))"
fi

if [ -n "${ARCHIVE_TARGET:-}" ] && log_is_counts_free "$ARCHIVE_TARGET"; then
  echo 'Restored.'
else
  echo "Restored. Rows now in the scratch database:"
  psql "$DB_URL" -At -c "select 'spaces', count(*) from public.spaces union all
                         select 'memberships', count(*) from public.memberships union all
                         select 'profiles', count(*) from public.profiles union all
                         select 'files', count(*) from public.files"
fi

# Pull request dry run only: apply this branch's migrations that the backed-up project hasn't
# run yet (APPLIED_MIGRATIONS_FILE lists the versions it has), so the PR's new tests find their
# tables, and so each new migration is proven on a copy of real data. The monthly restore test
# leaves APPLIED_MIGRATIONS_FILE unset and tests the backup exactly as it is.
if [ -n "${APPLIED_MIGRATIONS_FILE:-}" ]; then
  [ -s "$APPLIED_MIGRATIONS_FILE" ] || { echo "APPLIED_MIGRATIONS_FILE is empty or missing" >&2; exit 1; }
  pending=0
  for f in "$repo"/supabase/migrations/*.sql; do
    version="$(basename "$f")"; version="${version%%_*}"
    if ! grep -qx "$version" "$APPLIED_MIGRATIONS_FILE"; then
      echo "Applying new migration $(basename "$f")"
      psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" \
        --single-transaction --variable ON_ERROR_STOP=1 --quiet --file "$f"
      pending=$((pending + 1))
    fi
  done
  echo "$pending new migration(s) applied on top of the restored copy."
fi

# The repo's database tests, run against the restored copy.
mkdir -p supabase/tests
cp -R "${TEST_REPO:-$repo}/supabase/tests/database" supabase/tests/
# Older cancellation tests count unrelated restored subscriptions. Backport
# only the reviewed fixture isolation change for that exact test file.
legacy=supabase/tests/database/44_cancel_membership.test.sql
if [ -n "${ARCHIVE_TARGET:-}" ] && [ -f "$legacy" ] &&
   [ "$(sha256sum "$legacy" | cut -d' ' -f1)" = 7d0663174794a735b64bb7f6d7426eb1091d3fe514863a5559c33b7cd70cb961 ]; then
  echo "Backporting fixture-only cancellation assertions for legacy test 44"
  patch --batch --fuzz=0 "$legacy" < "$repo/scripts/backup/legacy-cancellation.patch"
fi
# The tests come from the backup's own commit, which can be ahead of the updates the project had been given. The tests for
# those updates then fail. That's said here so nobody looks for a fault in the app; the result stays what the tests say.
if [ -n "${ARCHIVE_TARGET:-}" ]; then
  behind=$(behind_by "$dump/manifest.txt")
  if [ -z "$behind" ]; then
    echo "This backup doesn't say which updates it had."
  elif [ "$behind" -gt 0 ]; then
    echo "::warning::This backup is $behind update(s) behind its tests: it was taken before they were released. Tests of those updates fail."
  else
    echo 'This backup has every update its tests expect.'
  fi
fi
# A staging backup carries staging's lighter job schedules (scripts/staging/light-cron.sql), which
# fail 10_day_engine test 48 (#619, 20 Dec: the Sunday test missed this step). The restored copy is
# complete and checked by now, so only the test phase uses the migrations' schedules. A production
# backup is always tested exactly as it is.
if tests_need_migration_schedules "${ARCHIVE_TARGET:-}"; then
  psql "$DB_URL" -Xq -v ON_ERROR_STOP=1 -v target=staging -f "$repo/scripts/staging/light-cron-undo.sql" >/dev/null
  echo 'Applied migration schedules to the local pgTAP copy.'
fi
if [ "${FULL_DRILL:-}" = 1 ] || { [ -n "${ARCHIVE_TARGET:-}" ] && log_is_counts_free "$ARCHIVE_TARGET"; }; then
  # TAP diagnostics can include fixture data. Keep only counts, SQL basenames and failed test numbers.
  status=0
  supabase test db >"$scratch/tap.log" 2>&1 || status=$?
  grep -E "[(]Wstat:.*Failed: [1-9]" "$scratch/tap.log" | grep -Eo "[a-zA-Z0-9_]+[.]test[.]sql" || true
  grep -E '^(Files=|Result:|[[:space:]]*Failed tests?:)' "$scratch/tap.log" || true
  grep -Eo '[a-zA-Z0-9_]+[.]test[.]sql:[0-9]+: ERROR:' "$scratch/tap.log" || true
  # How many lines were skipped because a switch is on in this copy, and no more than that (scripts/ci/switch-skips.sh).
  TESTS_DIR="$scratch/supabase/tests/database" bash "$repo/scripts/ci/switch-skips.sh" copy postgresql://postgres:postgres@127.0.0.1:54322/postgres || status=1
  echo "Recovery through pgTAP seconds: $(( $(date +%s) - DRILL_START ))"
  exit "$status"
fi
supabase test db
