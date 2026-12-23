#!/usr/bin/env bash
# The three dates of a move of everyone (Go live, step move, no family named), checked against each other and today
# before anything runs. A wrong year would move nearly everyone who ever paid, and an empty moved_before would run the
# beta families' history again over the days they have lived in v2 (MOVE-REVIEW, #698).
# Usage: check-dates.sh CUTOVER MOVED_BEFORE RUNNING_ON [TODAY]   (YYYY-MM-DD; TODAY is for the test)
set -euo pipefail
cutover=${1:-} moved_before=${2:-} running_on=${3:-} today=${4:-$(TZ=Africa/Lagos date +%F)}
stop() { echo "::error::$1"; exit 1; }
[ -n "$running_on" ] || stop "Fill in running_on: only members with a running membership move (Muheez, 22 Dec)."
[ -n "$moved_before" ] || stop "Fill in moved_before, or the beta families' history is run again over their days in v2."
for d in "$cutover" "$moved_before" "$running_on" "$today"; do
  # A real day, not only the right shape: 2026-02-30 is refused.
  [ "$(date -u -d "$d" +%F 2>/dev/null)" = "$d" ] || stop "$d is not a real date (YYYY-MM-DD)."
done
# Days since 1970, so the gaps can be counted.
n() { echo $(( $(date -u -d "$1" +%s) / 86400 )); }
gap=$(( $(n "$cutover") - $(n "$today") ))
[ "$gap" -ge -2 ] && [ "$gap" -le 2 ] || stop "cutover $cutover is more than 2 days from today ($today)."
for pair in "moved_before $moved_before" "running_on $running_on"; do
  read -r name value <<<"$pair"
  before=$(( $(n "$cutover") - $(n "$value") ))
  [ "$before" -ge 0 ] || stop "$name $value is after the cutover, $cutover."
  [ "$before" -le 2 ] || stop "$name $value is more than 2 days before the cutover, $cutover."
done
echo "Dates agree: cutover $cutover, moved_before $moved_before, running_on $running_on (today $today)."
