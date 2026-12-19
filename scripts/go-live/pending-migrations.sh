#!/usr/bin/env bash
# QA-1h: how many of the repo's migrations production hasn't applied, from production's own record.
# Usage: pending-migrations.sh <migrations-dir> <file of applied versions, one per line>
# Prints the count, then the files not applied (oldest first). Exits 2 if the applied list is empty: that is a failed
# read (production has had migrations since 15 Dec), never "0 pending".
set -euo pipefail
dir="${1:?migrations dir}"; remote="${2:?applied versions file}"
applied=$(grep -oE '^[[:space:]]*[0-9]{14}' "$remote" | sed -E 's/^[[:space:]]+//' | sort -u || true)
if [ -z "$applied" ]; then echo "pending-migrations: production's applied list is empty or unreadable" >&2; exit 2; fi
missing=$(for f in "$dir"/*.sql; do b=$(basename "$f"); v=${b%%_*}; grep -qx "$v" <<<"$applied" || echo "$b"; done | sort)
if [ -z "$missing" ]; then echo 0; else wc -l <<<"$missing" | tr -d ' '; echo "$missing"; fi
