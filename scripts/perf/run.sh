#!/usr/bin/env bash
# SLOW-LIST (Reviewer, #830 29 Dec 15:12): how long every public function and scheduled job takes, with made-up people.
# Usage: scripts/perf/run.sh LABEL MEMBERS [UPDATE.sql ...]
#   Makes a throwaway database with every migration, then the given updates in name order (for a release still to
#   come), seeds MEMBERS made-up members (seed.sql), times each call three times (time.sql) and writes the medians to
#   scripts/perf/out/LABEL.csv. Nothing reaches staging or production.
#   By default it starts its own Postgres in a temporary folder (needs initdb, pg_ctl and psql; as root it runs them as
#   nobody). With PERF_PSQL="psql -h HOST -p PORT -U postgres" it uses that server instead, in a new database
#   perf_LABEL, which it drops at the end unless PERF_KEEP=1.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
HERE="$ROOT/scripts/perf"
LABEL=${1:?label}; MEMBERS=${2:?members}; shift 2
DB=perf_$(echo "$LABEL" | tr -c 'a-zA-Z0-9_\n' '_')
mkdir -p "$HERE/out"
if [ -z "${PERF_PSQL:-}" ]; then
  BIN=${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin | tail -1)}
  WORK=$(mktemp -d); PORT=${PORT:-55449}
  as_db() { if [ "$(id -u)" = 0 ]; then su -s /bin/bash nobody -c "$*"; else bash -c "$*"; fi; }
  [ "$(id -u)" = 0 ] && chown nobody "$WORK"
  trap 'as_db "$BIN/pg_ctl -D $WORK/data stop -m fast" >/dev/null 2>&1 || true; rm -rf "$WORK"' EXIT
  as_db "$BIN/initdb -D $WORK/data -U postgres -A trust >/dev/null && $BIN/pg_ctl -D $WORK/data -o \"-p $PORT -k $WORK -c listen_addresses=''\" -l $WORK/log start >/dev/null"
  PSQL="psql -h $WORK -p $PORT -U postgres"
  FRESH=1
else
  PSQL=$PERF_PSQL
  FRESH=0
  $PSQL -X -q -d postgres -c "drop database if exists $DB" -c "create database $DB encoding 'UTF8' template template0"
  [ "${PERF_KEEP:-0}" = 1 ] || trap "$PSQL -X -q -d postgres -c 'drop database if exists $DB' >/dev/null 2>&1 || true" EXIT
fi
[ "$FRESH" = 1 ] && $PSQL -X -q -d postgres -c "create database $DB encoding 'UTF8' template template0"
Q="$PSQL -X -q -v ON_ERROR_STOP=1 -d $DB"
# The roles already exist on a shared server: the stub's first lines may fail there, and that's fine.
$PSQL -X -q -d "$DB" -f "$ROOT/scripts/security/supabase-stub.sql" >/dev/null 2>&1 || true
$Q -f "$HERE/cron-record.sql" >/dev/null
for f in "$ROOT"/supabase/migrations/*.sql "$@"; do
  [ -f "$f" ] || continue
  sed -E 's/^\s*create extension if not exists pg_cron[^;]*;/-- pg_cron skipped locally/I' "$f" | $Q -f - >/dev/null || { echo "FAILED: $f"; exit 1; }
done
start=$(date +%s)
$Q -v members="$MEMBERS" -f "$HERE/seed.sql" >/dev/null
echo "$LABEL: seeded $MEMBERS members in $(( $(date +%s) - start ))s"
start=$(date +%s)
$PSQL -X -q -d "$DB" -f "$HERE/time.sql" >/dev/null 2>"$HERE/out/$LABEL.log" || true
echo "$LABEL: timed $($Q -At -c 'select count(*) from perf.calls') calls in $(( $(date +%s) - start ))s"
$Q -c "\\copy (select '$LABEL' as label, $MEMBERS as members, c.name, c.who,
  percentile_disc(0.5) within group (order by r.ms) as median_ms, max(r.ms) as max_ms,
  (array_agg(r.err order by r.run))[1] as error, c.sql
  from perf.calls c join perf.results r on r.call_id = c.id group by c.id order by median_ms desc) to '$HERE/out/$LABEL.csv' csv header"
echo "$LABEL: $HERE/out/$LABEL.csv"
