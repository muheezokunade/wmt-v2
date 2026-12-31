#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
# A normal archive must include Auth. A missing app schema is valid only before rollout.
source ./restore-policy.sh
test "$(restore_mode staging t)" = full
test "$(restore_mode production t)" = full
test "$(restore_mode production f)" = empty
if restore_mode staging f || restore_mode production ""; then exit 1; fi
test "$(backup_tests 0123456789012345678901234567890123456789)" = 0123456789012345678901234567890123456789
if backup_tests main || backup_tests "" || backup_tests '0123456789012345678901234567890123456789/..'; then exit 1; fi
# A backup taken between a merge and its release says how many updates its tests are ahead by. An older one says nothing.
manifest=$(mktemp); trap 'rm -f "$manifest"' EXIT
said() { printf '%s\n' 'created_at=x' "$@" >"$manifest"; behind_by "$manifest"; }
test "$(said 'migrations=20261130224500 20261201090000 20261202090000 ' 'applied=20261130224500 20261201090000 20261202090000')" = 0
test "$(said 'migrations=20261130224500 20261201090000 20261202090000 ' 'applied=20261130224500')" = 2
test "$(said 'migrations=20261130224500 ' 'applied=20261130224500 20261201090000')" = 0
test -z "$(said 'migrations=20261130224500 ')"
test -z "$(said 'migrations=20261130224500 ' 'applied=')"
grep -q 'applied=\$applied' dump.sh
# The part of dump.sh that reads it, with a psql that fails: the backup goes on, and says nothing about the updates.
part=$(sed -n '/^applied=/,/not affected/p' dump.sh); test -n "$part"
test "$(set -eu; DB_URL=x; psql() { return 1; }; eval "$part" >/dev/null; echo "went on:$applied")" = 'went on:'
test "$(set -eu; DB_URL=x; psql() { echo '1 2'; }; eval "$part"; echo "$applied")" = '1 2'
test "$(grep -n 'behind_by "$dump/manifest.txt"' restore-test.sh | cut -d: -f1)" -lt "$(grep -n 'supabase test db' restore-test.sh | head -1 | cut -d: -f1)"
# A run started by hand is for the one project chosen, says which it saved, and fails if it saved nothing.
workflow=../../.github/workflows/backups.yml
grep -q "github.event_name == 'workflow_dispatch' && format('\[\"{0}\"\]', inputs.target) ||" "$workflow"
grep -q "format('Backups: {0} {1}', inputs.action, inputs.target)" "$workflow"
grep -q 'echo "::notice::Saved ${{ matrix.target }}: ' "$workflow"
grep -A6 'Nothing would be saved, so this fails' "$workflow" | grep -q 'exit 1'
tests_need_migration_schedules staging
if tests_need_migration_schedules production || tests_need_migration_schedules ""; then exit 1; fi
# Production's numbers never reach the public log; anything that isn't staging counts as production.
log_is_counts_free production
log_is_counts_free ""
if log_is_counts_free staging; then exit 1; fi
test "$(grep -c 'log_is_counts_free' restore-test.sh)" = 3
grep -q "drill.py.*--quiet" restore-test.sh
test "$(grep -c 'select .*count' check-auth.sh)" = 3
test "$(grep -n 'if \[ "$1" != staging \]' check-auth.sh | cut -d: -f1)" -lt "$(grep -n 'count(\*)' check-auth.sh | head -1 | cut -d: -f1)"
# Every archive is compared with its backup before anyone signs in, not only the full staging drill.
test "$(grep -c 'drill.py' restore-test.sh)" = 2
test "$(grep -n 'drill.py' restore-test.sh | tail -1 | cut -d: -f1)" -lt "$(grep -n 'check-auth.sh' restore-test.sh | cut -d: -f1)"
# Every route to the tests on a staging archive passes through it: the Sunday test and the full drill.
schedules=$(grep -n '^if tests_need_migration_schedules "${ARCHIVE_TARGET:-}"; then' restore-test.sh | cut -d: -f1)
drill=$(grep -n 'supabase test db >' restore-test.sh | cut -d: -f1)
plain=$(grep -n '^supabase test db$' restore-test.sh | cut -d: -f1)
test "$schedules" -lt "$drill"
test "$schedules" -lt "$plain"
echo 'Restore policies passed'
