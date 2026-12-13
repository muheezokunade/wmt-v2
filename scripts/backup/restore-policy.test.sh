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
echo 'Restore policies passed'
