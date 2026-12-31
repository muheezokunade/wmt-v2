#!/bin/bash
# UNDO-WEDNESDAY, part 2's proof: the app's way-back branch (app-back.sh) builds, passes its tests, and asks only for what
# the database has, both before the page runs (the six updates in) and after it. Local only; made-up databases only.
#
#   BEFORE_DB=<release's database> AFTER_DB=<the same after the page, this way> \
#     scripts/undo-wednesday/app-prove.sh <way-back branch>
#
# BEFORE_DB and AFTER_DB: prove.sh leaves uw_wed's copies (uw_ca after everything, uw_cs after solah). Connection: the usual
# PGHOST, PGPORT and PGUSER. Builds with made-up public values, as CI's size check does. Prints what it finds; exits non-zero
# if the branch doesn't build, a test fails, or the app names a function the database doesn't have, either side.
set -uo pipefail
branch=${1:?the way-back branch}
: "${BEFORE_DB:?}" "${AFTER_DB:?}"
root=$(cd "$(dirname "$0")/../.." && pwd)
tree=$(mktemp -d /tmp/undo-app-XXXX); rmdir "$tree"
git -C "$root" worktree add -q --detach "$tree" "$branch" || exit 1
trap 'git -C "$root" worktree remove --force "$tree"' EXIT
cd "$tree"
[ -d "$root/node_modules" ] && ln -s "$root/node_modules" node_modules || npm ci --silent
fail=0
step() { local name=$1; shift; if "$@" > "/tmp/undo-app-$name.log" 2>&1; then echo "ok - $name"; else echo "not ok - $name (see /tmp/undo-app-$name.log)"; fail=1; fi; }
step types npx tsc -b
step lint npx eslint .
step unit npx vitest run
step build env VITE_SUPABASE_URL=https://example.supabase.co VITE_SUPABASE_ANON_KEY=example VITE_SENTRY_DSN=https://example@o1.ingest.sentry.io/1 npx vite build --manifest --outDir /tmp/undo-app-dist --emptyOutDir
# Today's size, for reading: the gate itself is CI's, whose installed packages can differ from this machine's.
node scripts/check-bundle-size.mjs /tmp/undo-app-dist 2>&1 | grep -E '^Today, signed in:' | sed 's/^/# /'
# The functions the app and Workers name: every public function of either database whose name the source spells out in
# quotes. Each must be there on both sides, with the same arguments.
fns() { psql -X -At -d "$1" -c "select p.proname || '(' || coalesce(array_to_string(p.proargnames, ','), '') || ')' from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' order by 1"; }
fns "$BEFORE_DB" > /tmp/undo-app-before.txt; fns "$AFTER_DB" > /tmp/undo-app-after.txt
names=$(cut -d'(' -f1 /tmp/undo-app-before.txt /tmp/undo-app-after.txt | sort -u)
used=$(for n in $names; do grep -rqE "['\"\`]$n['\"\`]" src workers 2>/dev/null && echo "$n"; done)
missing=0
for n in $used; do
  b=$(grep -E "^$n\(" /tmp/undo-app-before.txt | sort | tr '\n' ' '); a=$(grep -E "^$n\(" /tmp/undo-app-after.txt | sort | tr '\n' ' ')
  if [ -z "$b" ]; then echo "not ok - the app names $n, which the database before the page doesn't have"; missing=1
  elif [ -z "$a" ]; then echo "not ok - the app names $n, which the page takes away"; missing=1
  elif [ "$b" != "$a" ]; then echo "# $n changes at the page: before ${b}· after $a"; fi
done
echo "# the app names $(printf '%s\n' "$used" | grep -c .) public functions"
[ $missing -eq 0 ] && echo "ok - every function the app names is there before and after the page" || fail=1
exit $fail
