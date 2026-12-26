#!/usr/bin/env bash
# COACH: the coach's database on staging, before its pull request merges. Not through `supabase db push`: see before.sql.
#   DB_URL=… PROJECT_REF=… bash scripts/staging/coach-database/run.sh apply|undo
# One transaction: all of it, or nothing. Staging only.
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../../.." && pwd)

if [ "${PROJECT_REF:-}" = "hnrqxljywcecfucvtyrh" ]; then echo "::error::This is production. The coach's database goes there only through a release."; exit 1; fi
if [ "${PROJECT_REF:-}" != "ymyijyrbcnudogecvacd" ]; then echo "::error::Staging only."; exit 1; fi

shopt -s nullglob
found=("$root"/supabase/migrations/*_coach.sql)
if [ "${#found[@]}" -ne 1 ]; then echo "::error::Expected one migration called coach, found ${#found[@]}."; exit 1; fi

case "${1:-}" in
  apply) files=(-f "$here/before.sql" -f "${found[0]}" -f "$here/after.sql") ;;
  undo) files=(-f "$here/undo.sql") ;;
  *) echo "apply or undo?" >&2; exit 2 ;;
esac
bash "$root/scripts/go-live/private-log.sh" psql "$DB_URL" -X -qAt -v ON_ERROR_STOP=1 --single-transaction "${files[@]}"
