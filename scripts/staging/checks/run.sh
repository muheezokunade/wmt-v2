#!/usr/bin/env bash
set -euo pipefail
case "${CHECK:?Choose a check}" in
  end-season) script=end-season.sql ;;
  report-post) script=report-post.sql ;;
  notify-once) script=notify-once.sql ;;
  bell-count) script=bell-count.sql ;;
  month-recap) script=month-recap.sql ;;
  pardon-panel) script=pardon-panel.sql ;;
  leave-carry) script=leave-carry.sql ;;
  missed-day) script=missed-day.sql ;;
  *) echo "Unknown staging check." >&2; exit 1 ;;
esac
if [[ "$CHECK" == pardon-panel || "$CHECK" == leave-carry || "$CHECK" == missed-day ]]; then
  # The proof creates its own synthetic fixtures in an isolated transaction.
  psql "${DB_URL:?Database address required}" -X -qAt -v ON_ERROR_STOP=1 -f "$(dirname "$0")/$script"
  exit
fi
psql "${DB_URL:?Database address required}" -X -qAt -v ON_ERROR_STOP=1 \
  -v leave_bell_unread="${LEAVE_BELL_UNREAD:-false}" -v reporter_first_name="${REPORTER_FIRST_NAME:-}" -v first_name="${FIRST_NAME:?Enter a test first name}" -f "$(dirname "$0")/$script"
