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
supabase db dump --linked --data-only --use-copy -f "$out/data.sql"
# The app's own data only (no Supabase Auth tables): what the scratch restore test loads, because
# a scratch database's Auth version may differ from the project's (data.sql is for real restores).
supabase db dump --linked --data-only --use-copy --schema public,private -f "$out/app-data.sql"

{
  echo "created_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "project_ref=${PROJECT_REF:-unknown}"
  echo "git_sha=${GITHUB_SHA:-local}"
  echo "migrations=$(ls supabase/migrations | sed 's/_.*//' | tr '\n' ' ')"
  for f in roles schema data app-data; do echo "${f}_bytes=$(wc -c < "$out/$f.sql" | tr -d ' ')"; done
} > "$out/manifest.txt"
cat "$out/manifest.txt"
