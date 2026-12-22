#!/usr/bin/env bash
# LAUNCH-NIGHT (#27, 22 Dec): 80 newcomers on the night of 30 December, all at once, on a throwaway local Postgres 16 with
# every migration applied. Each is its own connection, as each phone is: save a place, sign in, open the invite link,
# Welcome, a January goal, then on the 31st a tick, Close your day and tomorrow's plan. Prints how many of the 80 got
# through each step and how long it took. Touches no shared database.
# Usage: scripts/load/launch-night.sh [people]   (needs initdb, pg_ctl and psql; as root it runs them as nobody)
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
BIN=${PG_BIN:-/usr/lib/postgresql/16/bin}
PEOPLE=${1:-80}
WORK=$(mktemp -d)
PORT=${PORT:-55443}
as_db() { if [ "$(id -u)" = 0 ]; then su -s /bin/bash nobody -c "$*"; else bash -c "$*"; fi; }
[ "$(id -u)" = 0 ] && chown nobody "$WORK"
trap 'as_db "$BIN/pg_ctl -D $WORK/data stop -m fast" >/dev/null 2>&1 || true; rm -rf "$WORK"' EXIT
as_db "$BIN/initdb -D $WORK/data -U postgres -A trust >/dev/null && $BIN/pg_ctl -D $WORK/data -o \"-p $PORT -k $WORK -c listen_addresses='' -c max_connections=200\" -l $WORK/log start >/dev/null"
PSQL=(psql -X -q -h "$WORK" -p "$PORT" -U postgres -v ON_ERROR_STOP=1)
"${PSQL[@]}" -f "$ROOT/scripts/security/supabase-stub.sql" >/dev/null
# As on Supabase: auth.uid() and auth.role() read the claims object too (the app sends the claims object).
"${PSQL[@]}" -c "create or replace function auth.uid() returns uuid language sql stable as \$\$ select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid \$\$; create or replace function auth.role() returns text language sql stable as \$\$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role') \$\$;" >/dev/null
for f in "$ROOT"/supabase/migrations/*.sql; do
  sed -E 's/^\s*create extension if not exists pg_cron[^;]*;/-- pg_cron skipped locally/I' "$f" | "${PSQL[@]}" >/dev/null
done
"${PSQL[@]}" -f "$ROOT/scripts/load/launch-night-setup.sql" >/dev/null
echo "Sign-ups open: $("${PSQL[@]}" -At -c "select public.season_open('2027')")"

start=$(date +%s.%N)
for n in $(seq 1 "$PEOPLE"); do
  psql -X -h "$WORK" -p "$PORT" -U postgres -v n="$n" -f "$ROOT/scripts/load/launch-night-person.sql" >"$WORK/p$n.out" 2>&1 &
done
wait
took=$(echo "$(date +%s.%N) - $start" | bc)

echo "People: $PEOPLE, all at once. Took ${took}s."
for step in place join focus starter covenant consent done goal today tick close tomorrow; do
  ok=$(grep -h '^RESULT' "$WORK"/p*.out | grep -c " $step=t\b\|^RESULT $step=t\b" || true)
  echo "  $step: $ok of $PEOPLE"
done
errors=$(grep -h 'ERROR' "$WORK"/p*.out | sed -E 's/^psql:[^:]*:[0-9]+: //' | sort | uniq -c | sort -rn || true)
[ -n "$errors" ] && { echo "Errors (count, message):"; echo "$errors" | head -20; }
"${PSQL[@]}" -At <<'SQL'
select 'Afterwards: members ' || count(*) filter (where role = 'member') || ', invite uses ' ||
       (select use_count from public.invites where code = 'launch-night-invite') || ', places saved ' ||
       (select count(*) from public.website_registrations where season = '2027') || ', Welcome finished ' ||
       (select count(*) from public.onboarding where completed_at is not null) || ', trials started ' ||
       (select count(*) from public.subscriptions where trial_ends_at is not null) || ', ticks ' ||
       (select count(*) from public.task_days where done) || ', days closed ' ||
       (select count(*) from public.journal_entries)
  from public.memberships where space_id = (select id from public.spaces where slug = 'wmt');
SQL
grep -q 'ERROR' "$WORK"/p*.out && exit 1 || exit 0
