#!/usr/bin/env bash
# SLOW-LIST: the six runs the Reviewer asked for (#830 29 Dec 15:12), at 100 and 1,000 members:
#   main; main with Thursday's six updates; and those with 998100 to 998900 as well.
# Usage: scripts/perf/all.sh THURSDAY_DIR LATER_DIR   (folders holding those updates' .sql files)
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
THU=${1:?folder with the Thursday updates}; LATER=${2:?folder with 998100 to 998900}
for n in 100 1000; do
  "$HERE/run.sh" "main-$n" "$n"
  "$HERE/run.sh" "thursday-$n" "$n" "$THU"/*.sql
  "$HERE/run.sh" "later-$n" "$n" "$THU"/*.sql "$LATER"/*.sql
done
