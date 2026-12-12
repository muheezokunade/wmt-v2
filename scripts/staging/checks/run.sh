#!/usr/bin/env bash
set -euo pipefail
case "${CHECK:?Choose a check}" in
  end-season) script=end-season.sql ;;
  month-recap) script=month-recap.sql ;;
  *) echo "Unknown staging check." >&2; exit 1 ;;
esac
psql "${DB_URL:?Database address required}" -X -qAt -v ON_ERROR_STOP=1 \
  -v first_name="${FIRST_NAME:?Enter a test first name}" -f "$(dirname "$0")/$script"
