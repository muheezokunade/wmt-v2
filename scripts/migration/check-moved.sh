#!/usr/bin/env bash
# Go live, step move, with families named: refuses a family that has already moved, unless "again" is ticked.
# Naming one again copies the old app's streak over the one they carried into v2. Their old app has moved on without
# them, so it says 0, and they lose it (tried on made-up members, 24 Dec).
# Usage: check-moved.sh "MOVED|TOTAL" AGAIN   (the first is moved-already.sql's line; AGAIN is true or false)
set -euo pipefail
counts=${1:-} again=${2:-false}
if ! [[ "$counts" =~ ^[0-9]+\|[0-9]+$ ]]; then echo "::error::Could not count who has moved already, so nothing is moved."; exit 1; fi
moved=${counts%|*} total=${counts#*|}
if [ "$moved" -eq 0 ]; then echo "None of the $total members of these families has moved yet."; exit 0; fi
if [ "$again" = true ]; then echo "$moved of the $total members have moved already; run again because \"again\" is ticked."; exit 0; fi
echo "::error::$moved of the $total members of these families have moved already, so nothing is moved. For everyone who is left, empty the families box and fill in the three dates. If one or two came over by themselves on an earlier day, fill in moved_before with tonight's date (YYYY-MM-DD) and they're left alone. Tick \"again\" only to finish a run that stopped halfway tonight: it copies the old app's streaks over theirs."
exit 1
