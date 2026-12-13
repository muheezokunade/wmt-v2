#!/usr/bin/env bash
# F-19 (#272): apply every migration to a throwaway local Postgres 16 and print the
# SECURITY DEFINER catalog (who can call each function). Touches no shared database.
# Usage: scripts/security/local-catalog.sh   (run as a normal user; needs initdb, pg_ctl, psql)
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
BIN=${PG_BIN:-/usr/lib/postgresql/16/bin}
WORK=$(mktemp -d)
PORT=${PORT:-55433}
trap '"$BIN/pg_ctl" -D "$WORK/data" stop -m fast >/dev/null 2>&1 || true; rm -rf "$WORK"' EXIT
"$BIN/initdb" -D "$WORK/data" -U postgres -A trust >/dev/null
"$BIN/pg_ctl" -D "$WORK/data" -o "-p $PORT -k $WORK -c listen_addresses=''" -l "$WORK/log" start >/dev/null
PSQL=(psql -q -h "$WORK" -p "$PORT" -U postgres -v ON_ERROR_STOP=1)
"${PSQL[@]}" -f "$ROOT/scripts/security/supabase-stub.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  # pg_cron isn't in a plain Postgres; the stub provides cron.schedule instead.
  sed -E 's/^\s*create extension if not exists pg_cron[^;]*;/-- pg_cron skipped locally/I' "$f" | "${PSQL[@]}" >/dev/null
done
psql -h "$WORK" -p "$PORT" -U postgres -At -F'|' -f "$ROOT/docs/security/definer-catalog.sql"
