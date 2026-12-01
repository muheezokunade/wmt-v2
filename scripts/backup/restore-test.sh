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
psql "$DB_URL" --single-transaction --variable ON_ERROR_STOP=1 \
  --file "$dump/roles.sql" \
  --file "$dump/schema.sql" \
  --command 'SET session_replication_role = replica' \
  --file "$dump/app-data.sql"

echo "Restored. Rows now in the scratch database:"
psql "$DB_URL" -At -c "select 'spaces', count(*) from public.spaces union all
                       select 'memberships', count(*) from public.memberships union all
                       select 'profiles', count(*) from public.profiles union all
                       select 'files', count(*) from public.files"

# The repo's database tests, run against the restored copy.
mkdir -p supabase/tests
cp -R "$repo/supabase/tests/database" supabase/tests/
supabase test db
