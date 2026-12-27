#!/usr/bin/env bash
# FIRST-CLOSES (Reviewer, #830 27 Dec 20:26): the check run on the pretend New Year's closes (changeover.sql), which uses
# made-up members only and is rolled back. Every day there must come out right, and a spoiled day must come out wrong.
set -u
db=${1:-${PRETEND_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}}
here=$(cd "$(dirname "$0")" && pwd)
fail=0
run() { psql "$db" -X -q -v ON_ERROR_STOP=1 -v no_skips=0 -v apart=1 -v first_closes=1 -v fc_released="$(date -u '+%Y-%m-%d %H:%M+00')" "$@" \
          -f "$here/../pretend-day/changeover.sql" 2>&1 | grep -v '^ok \|^#\|^1\.\.\|^[tf]$\|^$\|NOTICE:'; }
t() { if [ "$2" = "$3" ]; then echo "ok - FIRST-CLOSES: $1"; else echo "not ok - FIRST-CLOSES: $1"; echo "#   have: $2"; echo "#   want: $3"; fail=1; fi; }
clean=$(run); printf '%s\n' "$clean" | sed 's/^/#   /'
t "the run itself has no error" "$(printf '%s\n' "$clean" | grep -c 'ERROR\|^not ok')" "0"
t "every day closed from the 1st is right" "$(printf '%s\n' "$clean" | grep -o 'Wrong: [0-9]*' )" "Wrong: 0"
t "some days were checked" "$(printf '%s\n' "$clean" | grep -c '^FIRST-CLOSES.* [1-9][0-9]* days closed')" "1"
t "no day before the 1st is wrong or has a prayers row" "$(printf '%s\n' "$clean" | grep -o 'with a prayers row. By the old rule [0-9]* right, 0 wrong' | sed 's/[0-9]* right/N right/')" "with a prayers row. By the old rule N right, 0 wrong"
t "no wrong days listed" "$(printf '%s\n' "$clean" | grep -c 'WRONG')" "0"
spoiled=$(run -v fc_spoil=1); printf '%s\n' "$spoiled" | sed 's/^/#   /'
t "a spoiled status and a spoiled prayers row are both found" "$(printf '%s\n' "$spoiled" | grep -o 'Wrong: [0-9]*')" "Wrong: 2"
t "and listed, by id" "$(printf '%s\n' "$spoiled" | grep -c '^  WRONG [0-9a-f-]* 2027-01-01')" "2"
exit $fail
