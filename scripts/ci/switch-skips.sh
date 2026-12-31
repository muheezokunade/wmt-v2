#!/usr/bin/env bash
# A few database tests skip one line, "it's made switched off", on a restored copy where that switch has been switched on
# since (they set wmt.live_on). This says so.
#   scripts/ci/switch-skips.sh fresh <database URL>   a fresh database: any skip fails, by file and switch
#   scripts/ci/switch-skips.sh copy <database URL>    a restored copy: only how many. The log is public, so no names
set -euo pipefail
mode="${1:-}" db="${2:-}"
case "$mode" in fresh|copy) ;; *) echo 'usage: switch-skips.sh fresh|copy <database URL>' >&2; exit 2 ;; esac
[ -n "$db" ] || { echo 'A database URL is needed' >&2; exit 2; }
tests="${TESTS_DIR:-$(dirname "$0")/../../supabase/tests/database}"
files=$(grep -l 'wmt\.live_on' "$tests"/*.test.sql || true)
[ -n "$files" ] || { [ "$mode" = copy ] && exit 0; echo 'No test has this line any more: remove this check' >&2; exit 1; }
found=''
for file in $files; do
  output=$(psql "$db" -XAtq -f "$file" 2>&1) || true
  # A line that never ran would look like a line that wasn't skipped.
  grep -qE '^ok [0-9]+' <<<"$output" || { echo "$(basename "$file") didn't run" >&2; exit 1; }
  found+=$(grep -oiE '# skip [a-z0-9_]+: [a-z0-9_]+ has been switched on since it was made' <<<"$output" || true)
  [ -z "$found" ] || found="${found%$'\n'}"$'\n'
done
if [ -n "$found" ]; then
  if [ "$mode" = copy ]; then echo "Lines skipped because a switch is on here: $(grep -c . <<<"$found")"; exit 0; fi
  echo 'Skipped:'; printf '%s' "$found"
  echo '::error::A fresh database must check that these are made switched off'; exit 1
else
  echo 'Nothing skipped.'
fi
