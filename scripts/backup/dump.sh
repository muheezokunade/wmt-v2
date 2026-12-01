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

# Which migrations the project has, so a pull request's dry run can add only its own new ones.
psql "$DB_URL" -At -v ON_ERROR_STOP=1 -c "select version from supabase_migrations.schema_migrations order by version" \
  > "$out/migrations-applied.txt"
echo "The project has $(grep -c . "$out/migrations-applied.txt" || true) migration(s); latest $(tail -1 "$out/migrations-applied.txt")."

{
  echo "created_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "project_ref=${PROJECT_REF:-unknown}"
  echo "git_sha=${GITHUB_SHA:-local}"
  echo "migrations=$(ls supabase/migrations | sed 's/_.*//' | tr '\n' ' ')"
  for f in roles schema data app-data auth-triggers; do echo "${f}_bytes=$(wc -c < "$out/$f.sql" | tr -d ' ')"; done
} > "$out/manifest.txt"
cat "$out/manifest.txt"
