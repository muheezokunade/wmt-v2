#!/usr/bin/env bash
# CLOSE-SPEED (Reviewer, #830 27 Dec, c687 job 4): the 11pm close with 100 and 1,000 members, today's rule against
# PRAYERS-APART, each RUNS times (default 3), on a throwaway local Postgres with every migration. Prints each run and the
# middle one. Made-up members only; every run is rolled back.
set -uo pipefail
db=${1:-${CLOSE_SPEED_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}}
runs=${RUNS:-3}
here=$(cd "$(dirname "$0")" && pwd)
printf 'members|rule|calls|days|total ms|slowest call ms|ms a day\n'
for n in ${SIZES:-100 1000}; do
  for apart in 0 1; do
    out=()
    for r in $(seq 1 "$runs"); do
      res=$(psql "$db" -X -q -At -v ON_ERROR_STOP=1 -v n="$n" -v apart="$apart" -f "$here/close-speed.sql" 2>&1) || { echo "$res"; exit 1; }
      line=$(printf '%s\n' "$res" | grep '^CLOSE-SPEED|' | cut -d'|' -f2-)
      echo "# run $r: $line"
      [ "$r" = 1 ] && printf '%s\n' "$res" | grep '^RESULTS\|^ITEMS\|^EARLIER' | sed 's/^/#   /'
      out+=("$line")
    done
    printf '%s\n' "${out[@]}" | sort -t'|' -k5 -n | sed -n "$(( (runs + 1) / 2 ))p"
  done
done
