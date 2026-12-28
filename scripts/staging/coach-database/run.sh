#!/usr/bin/env bash
# COACH: the coach's database on staging. open and close are for the walk (.github/workflows/coach-walk-staging.yml), and close by
# hand when a walk died half way. apply and undo were for before the coach's pull request merged, not through `supabase db push`
# (see before.sql): they refuse now that its real update is there.
#   DB_URL=… PROJECT_REF=… bash scripts/staging/coach-database/run.sh open|close|apply|undo
# One transaction: all of it, or nothing. Staging only.
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../../.." && pwd)

if [ "${PROJECT_REF:-}" = "hnrqxljywcecfucvtyrh" ]; then echo "::error::This is production. The coach's database goes there only through a release."; exit 1; fi
case "${DB_URL:-}" in *hnrqxljywcecfucvtyrh*) echo "::error::That address is production's."; exit 1 ;; esac
if [ "${PROJECT_REF:-}" != "ymyijyrbcnudogecvacd" ]; then echo "::error::Staging only."; exit 1; fi

shopt -s nullglob
found=("$root"/supabase/migrations/*_coach.sql)
if [ "${#found[@]}" -ne 1 ]; then echo "::error::Expected one migration called coach, found ${#found[@]}."; exit 1; fi

case "${1:-}" in
  open) files=(-f "$here/open.sql") ;;
  close) files=(-f "$here/close.sql") ;;
  apply) files=(-f "$here/before.sql" -f "${found[0]}" -f "$here/after.sql") ;;
  undo) files=(-f "$here/undo.sql") ;;
  *) echo "open, close, apply or undo?" >&2; exit 2 ;;
esac
bash "$root/scripts/go-live/private-log.sh" psql "$DB_URL" -X -qAt -v ON_ERROR_STOP=1 --single-transaction "${files[@]}"
