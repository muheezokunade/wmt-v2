#!/usr/bin/env bash
# check-dates.sh: the values written down for both nights pass, and each mistake is refused.
set -euo pipefail
cd "$(dirname "$0")"
ok() { bash check-dates.sh "$@" >/dev/null || { echo "Should pass: $*"; exit 1; }; }
no() { if bash check-dates.sh "$@" >/dev/null; then echo "Should be refused: $*"; exit 1; fi; }
ok 2026-12-30 2026-12-29 2026-12-29 2026-12-29   # the night of 29 December
ok 2026-12-30 2026-12-29 2026-12-29 2026-12-30   # the same, after midnight
ok 2027-01-01 2027-01-01 2026-12-31 2027-01-01   # 1 January
no 2026-12-30 '' 2026-12-29 2026-12-29           # the beta families would be run again
no 2026-12-30 2026-12-29 '' 2026-12-29           # everyone who ever joined
no 2026-12-30 2026-12-29 2025-12-29 2026-12-29   # wrong year
no 2027-12-30 2026-12-29 2026-12-29 2026-12-29
no 2026-12-30 2026-12-31 2026-12-29 2026-12-29   # after the cutover
no 2026-12-30 2026-12-29 2026-12-31 2026-12-29
no 2026-12-30 2026-12-20 2026-12-29 2026-12-29   # too early: anyone moved after that day would be run again
no 2026-02-30 2026-12-29 2026-12-29 2026-12-29   # not a day
echo 'Move dates passed'
