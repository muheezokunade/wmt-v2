#!/usr/bin/env bash
# PRETEND-DAY (Reviewer, #830 27 Dec 06:34): one full made-up day on the release's own database, before every release.
# Made-up members, one of each kind, go from before Fajr to after the 23:00 close; what each sees and owes is checked
# against the answers in day.sql. One transaction, rolled back: nothing stays. Prints TAP. Exits non-zero if any check
# is wrong (a kind whose feature isn't in the release is skipped and says so), or if the day itself fails to run.
# Local or disposable databases only: it never names a real member.
set -uo pipefail
# PRETEND_NO_SKIPS=1 checks every kind, even one whose feature isn't in the release (to prove it finds faults).
db=${1:-${PRETEND_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}}
no_skips=${PRETEND_NO_SKIPS:-0}
# PRETEND_APART=1 sets the group's PRAYERS-APART date (the update must be in); without it the update is asleep.
apart=${PRETEND_APART:-0}
# PRETEND_FILE=changeover runs the pretend New Year (changeover.sql) instead of the one day.
file=${PRETEND_FILE:-day}
case "$file" in day|changeover) ;; *) echo "not ok - PRETEND_FILE must be day or changeover"; exit 1 ;; esac
here=$(cd "$(dirname "$0")" && pwd)
out=$(psql "$db" -X -q -v ON_ERROR_STOP=1 -v no_skips="$no_skips" -v apart="$apart" ${CHANGEOVER_DATE_30:+-v date_30=1} -f "$here/$file.sql" 2>&1)
status=$?
printf '%s\n' "$out" | grep -v '^[tf]$' | grep -v '^$'
if [ $status -ne 0 ]; then echo "not ok - the pretend day stopped before its checks (psql exit $status)"; exit 1; fi
if printf '%s\n' "$out" | grep -q '^not ok'; then exit 1; fi
printf '%s\n' "$out" | grep -q '^1\.\.' || { echo "not ok - no checks ran"; exit 1; }
# The plan line must match the checks that came out (Reviewer, c690: a name noted twice made 57 lines under a plan of 56).
planned=$(printf '%s\n' "$out" | sed -n 's/^1\.\.\([0-9]*\)$/\1/p' | head -1)
ran=$(printf '%s\n' "$out" | grep -cE '^(not )?ok [0-9]+ ')
if [ "$planned" != "$ran" ]; then echo "not ok - the plan says $planned checks and $ran came out"; exit 1; fi
