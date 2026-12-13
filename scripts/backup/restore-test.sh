#!/usr/bin/env bash
# F-09: restore a dump (from dump.sh) into a scratch Supabase database on this machine and run
# the pgTAP suite against it. "A backup restores into a scratch project and tests pass."
#
#   scripts/backup/restore-test.sh <dump-dir>
#
# The scratch project is a fresh `supabase init` in a temporary folder, so none of this repo's
# migrations are applied: everything in it comes from the backup. It loads app-data.sql (public
# and private schemas). data.sql also holds Supabase Auth's tables, which only restore into a
# project on the same Auth version, so they are for real restores into a hosted project.
set -euo pipefail
dump="$(cd "${1:?usage: restore-test.sh <dump-dir>}" && pwd)"
repo="$(cd "$(dirname "$0")/../.." && pwd)"
scratch="$(mktemp -d)"
trap 'cd "$scratch" && supabase stop --no-backup >/dev/null 2>&1 || true; rm -rf "$scratch"' EXIT

cd "$scratch"
supabase init --force >/dev/null
# The same Postgres major version as the projects (supabase/config.toml).
sed -i.bak 's/^major_version = .*/major_version = 17/' supabase/config.toml
supabase db start

# supabase_admin is the local superuser: the roles dump sets role parameters (for example
# log_min_messages) and the data load needs session_replication_role, which postgres may not set.
DB_URL="postgresql://supabase_admin:postgres@127.0.0.1:54322/postgres"
MIGRATION_DB_URL="postgresql://postgres:postgres@127.0.0.1:54322/postgres"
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
  --file "$dump/app-data.sql"

# Replay named pg_cron jobs as the same owner that applies migrations.
# Older backups have no cron dump.
if [ -s "$dump/cron-jobs.sql" ]; then
  psql "$MIGRATION_DB_URL" -q -v ON_ERROR_STOP=1 -f "$dump/cron-jobs.sql" >/dev/null
  echo "Restored $(grep -c . "$dump/cron-jobs.sql") pg_cron job(s)."
fi

echo "Restored. Rows now in the scratch database:"
psql "$DB_URL" -At -c "select 'spaces', count(*) from public.spaces union all
                       select 'memberships', count(*) from public.memberships union all
                       select 'profiles', count(*) from public.profiles union all
                       select 'files', count(*) from public.files"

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
      psql "$MIGRATION_DB_URL" \
        --single-transaction --variable ON_ERROR_STOP=1 --quiet --file "$f"
      pending=$((pending + 1))
    fi
  done
  echo "$pending new migration(s) applied on top of the restored copy."
fi

# The repo's database tests, run against the restored copy.
mkdir -p supabase/tests
cp -R "$repo/supabase/tests/database" supabase/tests/
supabase test db
