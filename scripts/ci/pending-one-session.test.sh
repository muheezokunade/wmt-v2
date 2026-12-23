#!/usr/bin/env bash
# Tests for pending-one-session.sh, with a stub `supabase` in a throwaway git repository. No database is needed: the
# stub records which migration files are in place when the database starts and when the pending ones are applied.
set -u
here=$(cd "$(dirname "$0")" && pwd)
script="$here/pending-one-session.sh"
fail=0
ok() { if eval "$2"; then echo "ok - $1"; else echo "not ok - $1"; fail=1; fi; }

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
stub="$work/supabase"
cat > "$stub" <<'EOF'
#!/usr/bin/env bash
case "$1 $2" in
  "db start") ls supabase/migrations > "$LOG.start" ;;
  "migration up") ls supabase/migrations > "$LOG.up"; [ -z "${STUB_FAIL_UP:-}" ] || { echo 'ERROR: function "patch" already exists' >&2; exit 1; } ;;
  "migration list") : ;;
esac
EOF
chmod +x "$stub"

repo() {
  rm -rf "$work/r" && mkdir -p "$work/r/supabase/migrations" && cd "$work/r" || exit 1
  git init -q && git config user.email t@example.invalid && git config user.name t
  echo 'select 1;' > supabase/migrations/20270101000000_a.sql
  echo 'select 2;' > supabase/migrations/20270102000000_b.sql
  git add -A && git commit -qm base
}
run() { LOG="$work/log" SUPABASE="$stub" bash "$script" "$(git rev-parse HEAD~1)" > "$work/out" 2>&1; }

# 1. Two new migrations: the database starts without them, and both are in place for the one `migration up`.
repo
echo 'select 3;' > supabase/migrations/20270103000000_c.sql
echo 'select 4;' > supabase/migrations/20270104000000_d.sql
echo 'select 22;' > supabase/migrations/20270102000000_b.sql   # a changed old file is not pending
git add -A && git commit -qm pr
rm -f "$work/log".*
run; code=$?
ok "two new migrations: passes" '[ $code -eq 0 ]'
ok "the database starts at the base level (no c or d)" '! grep -q -e _c.sql -e _d.sql "$work/log.start" && grep -q _b.sql "$work/log.start"'
ok "both new migrations are in place for the one migration up" 'grep -q _c.sql "$work/log.up" && grep -q _d.sql "$work/log.up"'
ok "the files are back where they were afterwards" '[ -f supabase/migrations/20270103000000_c.sql ] && [ -f supabase/migrations/20270104000000_d.sql ]'
ok "a changed old migration is not listed as pending" '! grep -q "  supabase/migrations/20270102000000_b.sql" "$work/out"'
ok "it says what it applied in one session" 'grep -q "in one session" "$work/out"'

# 2. The one-session failure is a failure.
rm -f "$work/log".*
STUB_FAIL_UP=1 LOG="$work/log" SUPABASE="$stub" bash "$script" "$(git rev-parse HEAD~1)" > "$work/out" 2>&1; code=$?
ok "a migration that fails in the shared session fails the check" '[ $code -ne 0 ] && grep -q "already exists" "$work/out"'

# 3. No new migrations: nothing to start.
repo
echo x > notes.txt && git add -A && git commit -qm pr
rm -f "$work/log".*
run; code=$?
ok "no new migrations: passes without starting a database" '[ $code -eq 0 ] && [ ! -f "$work/log.start" ]'

# 4. A new migration numbered before the base's newest is refused, as a release would refuse it.
repo
echo 'select 0;' > supabase/migrations/20270101500000_early.sql
git add -A && git commit -qm pr
rm -f "$work/log".*
run; code=$?
ok "a new migration that sorts before the base's newest fails, before any database starts" '[ $code -ne 0 ] && grep -q "sorts before" "$work/out" && [ ! -f "$work/log.start" ]'

# 5. If the database fails to start, the set-aside files still come back.
repo
echo 'select 3;' > supabase/migrations/20270103000000_c.sql
git add -A && git commit -qm pr
cat > "$work/bad" <<'EOF'
#!/usr/bin/env bash
exit 1
EOF
chmod +x "$work/bad"
SUPABASE="$work/bad" bash "$script" "$(git rev-parse HEAD~1)" > "$work/out" 2>&1; code=$?
ok "a database that won't start fails the check and puts the files back" '[ $code -ne 0 ] && [ -f supabase/migrations/20270103000000_c.sql ]'

exit $fail
