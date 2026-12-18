#!/usr/bin/env bash
# AUD2-14: times one WMT day for 1,000 synthetic members on a disposable LOCAL database (see members-1000.sql).
# Everything runs in one transaction that is rolled back, so the database is left as it was. It refuses any host
# but this machine, so it can never touch staging or production.
#   Usage: scripts/load/members-1000.sh [members]      (LOAD_DB overrides the local connection)
set -euo pipefail
db=${LOAD_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
case "$db" in *@127.0.0.1:*|*@localhost:*) ;; *) echo "Local database only: refusing to run"; exit 2 ;; esac
members=${1:-1000}
[[ $members =~ ^[0-9]+$ ]] && [ "$members" -ge 1 ] && [ "$members" -le 20000 ] || { echo "members must be 1 to 20000"; exit 2; }
echo "AUD2-14 load test: $members members, $(psql "$db" -X -qAt -c 'select version()' | cut -d, -f1), $(nproc) CPU"
PGOPTIONS="-c load.members=$members" psql "$db" -X -qAt -f "$(dirname "$0")/members-1000.sql"
