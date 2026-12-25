#!/usr/bin/env bash
# OWNER-ONLY (800000): if a table stays busy past the 60-second wait part of the way through, the update stops with P0001
# and none of the policies it already changed stays changed; run again once the table is free, it goes in whole.
# LOCAL DATABASE ONLY, with every update before 800000 applied and 800000 not yet (it refuses any other address).
# Not a *_local.sh on purpose: the race tests run on a database with every update applied, and this one needs 800000 not yet
# applied, so scripts/races/run.sh would only ever see it refuse. Run it by hand before the release (Claude 5, #830 25 Dec).
# Takes about 70 seconds. Check 5: while it waits, members' reads of subscriptions and memberships stay quick.
#   bash supabase/tests/owner_only_wait_before_800000.sh "postgresql://postgres:postgres@127.0.0.1:54322/postgres"
set -uo pipefail
DB="${1:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB" in postgresql://*@127.0.0.1:*) ;; *) echo "refusing a non-local database" >&2; exit 2 ;; esac
FILE="$(dirname "$0")/../migrations/20270222800000_owner_only.sql"
q() { psql "$DB" -X -qAt "$@"; }
policy() { q -c "select qual from pg_policies where tablename = '$1' and policyname = '$2'"; }
if [ "$(q -c "select to_regprocedure('public.member_whatsapp(uuid,uuid)') is not null")" = t ]; then echo "800000 is applied here already" >&2; exit 2; fi

echo "1..5"
# The last table in the list stays busy for 70 seconds, longer than the wait.
q -c "begin; lock table public.audit_log in access share mode; select pg_sleep(70); commit;" >/dev/null &
holder=$!
sleep 1
# As a release applies it: no transaction of its own around the file.
log=$(mktemp)
psql "$DB" -X -q -v ON_ERROR_STOP=1 -f "$FILE" >"$log" 2>&1 &
runner=$!
# While it waits for the busy table, members' reads aren't held up: each try lets go of every table it took.
slow=""
for i in 1 2 3 4 5 6 7 8 9 10; do
  sleep 2
  for t in subscriptions memberships; do
    ms=$(q -c "\\timing on" -c "select count(*) from public.$t" 2>&1 | sed -n 's/^Time: \([0-9.]*\) ms.*/\1/p' | tail -1)
    awk -v ms="${ms:-99999}" 'BEGIN { exit !(ms > 1500) }' && slow="$slow $t:${ms:-none}ms"
  done
done
wait $runner; status=$?
out=$(cat "$log"); rm -f "$log"
[ $status -ne 0 ] && echo "$out" | grep -q "stayed in use too long" \
  && echo "ok 1 - it stops with \"run this update again\" when a table stays busy" || echo "not ok 1 - status $status: $(echo "$out" | tail -2)"
policy payments payments_select | grep -q "{owner,admin}" \
  && echo "ok 2 - a policy changed before the busy table is as it was" || echo "not ok 2 - payments_select: $(policy payments payments_select)"
[ "$(q -c "select to_regprocedure('public.member_whatsapp(uuid,uuid)') is null")" = t ] \
  && echo "ok 3 - nothing after the policies went in" || echo "not ok 3 - member_whatsapp is there"
wait $holder
out=$(psql "$DB" -X -q -v ON_ERROR_STOP=1 -f "$FILE" 2>&1); status=$?
[ $status -eq 0 ] && policy payments payments_select | grep -q "{owner}" && policy audit_log audit_log_select | grep -q "{owner}" \
  && echo "ok 4 - run again with the table free, it goes in whole" || echo "not ok 4 - status $status: $(echo "$out" | tail -2)"
[ -z "$slow" ] && echo "ok 5 - while it waited, reading subscriptions and memberships took under 1.5 s each time" || echo "not ok 5 - slow reads:$slow"
