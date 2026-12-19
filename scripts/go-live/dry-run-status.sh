#!/usr/bin/env bash
# QA-1h: reads `supabase db push --dry-run` output on stdin and prints "<PASS|FAIL><tab><detail>" for readiness.
# The CLI lists pending files as " • 2027..._name.sql" (older versions printed supabase/migrations/...), and may end
# with "A new version of Supabase CLI is available", which is never the answer.
set -uo pipefail
out=$(grep -viE 'new version of supabase cli|recommend updating|^[[:space:]]*$' || true)
files=$(grep -oE '[0-9]{14}_[A-Za-z0-9_.-]+\.sql' <<<"$out" | sort -u)
n=$( [ -n "$files" ] && wc -l <<<"$files" | tr -d ' ' || echo 0)
if grep -qi 'up to date' <<<"$out"; then printf 'PASS\tproduction has every migration on main\n'
elif grep -qi 'before the last migration on remote' <<<"$out"; then printf "FAIL\t%s on main sit below production's newest: out of order\n" "$n"
elif [ "$n" -gt 0 ]; then printf 'FAIL\t%s on main not yet on production\n' "$n"
else printf "FAIL\tthe dry run didn't say: %s\n" "$(grep -viE '^initialising' <<<"$out" | tail -n 1 | head -c 200)"; fi
