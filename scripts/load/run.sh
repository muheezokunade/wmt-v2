#!/usr/bin/env bash
# AUD2-14: run the 1,000-member load test on a throwaway local Postgres 16, with every migration applied.
# Touches no shared database. Usage: scripts/load/run.sh   (needs initdb, pg_ctl and psql; as root it runs them as nobody)
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
BIN=${PG_BIN:-/usr/lib/postgresql/16/bin}
WORK=$(mktemp -d)
PORT=${PORT:-55442}
as_db() { if [ "$(id -u)" = 0 ]; then su -s /bin/bash nobody -c "$*"; else bash -c "$*"; fi; }
[ "$(id -u)" = 0 ] && chown nobody "$WORK"
trap 'as_db "$BIN/pg_ctl -D $WORK/data stop -m fast" >/dev/null 2>&1 || true; rm -rf "$WORK"' EXIT
as_db "$BIN/initdb -D $WORK/data -U postgres -A trust >/dev/null && $BIN/pg_ctl -D $WORK/data -o \"-p $PORT -k $WORK -c listen_addresses=''\" -l $WORK/log start >/dev/null"
PSQL=(psql -q -h "$WORK" -p "$PORT" -U postgres -v ON_ERROR_STOP=1)
"${PSQL[@]}" -f "$ROOT/scripts/security/supabase-stub.sql" >/dev/null
for f in "$ROOT"/supabase/migrations/*.sql; do
  # pg_cron isn't in a plain Postgres; the stub provides cron.schedule instead.
  sed -E 's/^\s*create extension if not exists pg_cron[^;]*;/-- pg_cron skipped locally/I' "$f" | "${PSQL[@]}" >/dev/null
done
"${PSQL[@]}" -f "$ROOT/scripts/load/load-1000.sql"
