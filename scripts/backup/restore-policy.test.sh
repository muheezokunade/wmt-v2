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
tests_need_migration_schedules staging
if tests_need_migration_schedules production || tests_need_migration_schedules ""; then exit 1; fi
# Every route to the tests on a staging archive passes through it: the Sunday test and the full drill.
schedules=$(grep -n '^if tests_need_migration_schedules "${ARCHIVE_TARGET:-}"; then' restore-test.sh | cut -d: -f1)
drill=$(grep -n 'supabase test db >' restore-test.sh | cut -d: -f1)
plain=$(grep -n '^supabase test db$' restore-test.sh | cut -d: -f1)
test "$schedules" -lt "$drill"
test "$schedules" -lt "$plain"
echo 'Restore policies passed'
