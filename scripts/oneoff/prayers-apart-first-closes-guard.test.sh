#!/usr/bin/env bash
# FIRST-CLOSES (Reviewer, #830 27 Dec 21:28): the check's two stops, on this database. It never ends green having checked
# nothing: with fc_released empty it says so and fails, and without PRAYERS-APART it says "not in yet" and fails. (Its
# answers on real closes are tested on the pretend New Year, prayers-apart-first-closes.test.sh, which comes with the
# update.) Read-only; no member data.
set -u
db=${1:-${PRETEND_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}}
here=$(cd "$(dirname "$0")" && pwd)
fail=0
t() { if [ "$2" = "$3" ]; then echo "ok - FIRST-CLOSES: $1"; else echo "not ok - FIRST-CLOSES: $1"; echo "#   have: $2"; echo "#   want: $3"; fail=1; fi; }
run() { out=$(psql "$db" -X -q "$@" 2>/dev/null); code=$?; }
in=$(psql "$db" -X -At -c "select to_regclass('private.day_prayers') is not null")
for f in prayers-apart-first-closes.sql prayers-apart-first-closes.private.sql; do
  run -v fc_released= -f "$here/$f"
  t "$f, fc_released empty: says so and fails" "$(grep -c 'fc_released is empty' <<<"$out") $([ $code -ne 0 ] && echo failed)" "1 failed"
  if [ "$in" = f ]; then
    run -f "$here/$f"
    t "$f, without PRAYERS-APART: says not in yet and fails" "$(grep -c 'not in yet' <<<"$out") $([ $code -ne 0 ] && echo failed)" "1 failed"
  else
    echo "ok - FIRST-CLOSES: $f, without PRAYERS-APART # SKIP the update is in this release"
  fi
done
exit $fail
