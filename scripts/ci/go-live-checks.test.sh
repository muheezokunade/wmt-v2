#!/usr/bin/env bash
# QA-1h (Reviewer, 19 Dec): tonight's go-live checks must be trustworthy.
#   1. go-live `check` said "not yet applied to production: 0" when 41 were pending: the count is now production's own
#      supabase_migrations.schema_migrations against the repo's files (scripts/go-live/pending-migrations.sh), not a
#      parse of `supabase migration list`.
#   2. Readiness failed `QF_CONTENT_SCOPE` "missing", which the runbook says to leave unset: unset is a pass now.
#   3. Readiness's "Migrations" row said "the dry run didn't say": the CLI lists pending files as " • <file>.sql" and
#      ends with an update notice. scripts/go-live/dry-run-status.sh reads either form and never quotes the notice.
set -u
fail=0
t() { if [ "$2" = "$3" ]; then echo "ok - QA-1h: $1"; else echo "not ok - QA-1h: $1 (have: $2, want: $3)"; fail=1; fi; }
fx=scripts/ci/fixtures/go-live
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT

# 1. Pending = repo files whose version production hasn't recorded.
mkdir "$tmp/m"
for v in 20270221700000_a 20270221710000_b 20270221720000_c 20270221730000_d; do : > "$tmp/m/$v.sql"; done
printf '20270221700000\n20270221710000\n' > "$tmp/remote"
t "two of four on production: 2 pending" "$(bash scripts/go-live/pending-migrations.sh "$tmp/m" "$tmp/remote" 2>/dev/null | head -1)" "2"
t "and it names the first one not applied" "$(bash scripts/go-live/pending-migrations.sh "$tmp/m" "$tmp/remote" 2>/dev/null | sed -n 2p)" "20270221720000_c.sql"
printf '20270221700000\n20270221710000\n20270221720000\n20270221730000\n' > "$tmp/remote"
t "all four on production: 0 pending" "$(bash scripts/go-live/pending-migrations.sh "$tmp/m" "$tmp/remote" 2>/dev/null | head -1)" "0"
: > "$tmp/empty"
t "an empty production list is an error, never 0 (a failed read)" "$(bash scripts/go-live/pending-migrations.sh "$tmp/m" "$tmp/empty" >/dev/null 2>&1; echo $?)" "2"
grep -q 'scripts/go-live/pending-migrations.sh' .github/workflows/go-live.yml; t "go-live's check step uses it" "$?" "0"
grep -q 'supabase_migrations.schema_migrations' .github/workflows/go-live.yml; t "reading production's own migration table" "$?" "0"

# 2. QF_CONTENT_SCOPE unset is right.
grep -q 'V_QF_CONTENT_SCOPE V_LIVE_WORKERS' .github/workflows/production-readiness.yml; t "QF_CONTENT_SCOPE is no longer a required variable" "$?" "1"
grep -q 'QF_CONTENT_SCOPE" PASS "unset' .github/workflows/production-readiness.yml; t "unset QF_CONTENT_SCOPE passes, as the runbook says" "$?" "0"

# 3. The dry run, read in each form.
s() { bash scripts/go-live/dry-run-status.sh < "$fx/$1" 2>/dev/null; }
t "pending files listed with bullets: FAIL with the count" "$(s dry-run-pending.txt)" "FAIL	2 on main not yet on production"
t "up to date (with an update notice after): PASS" "$(s dry-run-up-to-date.txt)" "PASS	production has every migration on main"
t "out of order: FAIL" "$(s dry-run-out-of-order.txt)" "FAIL	1 on main sit below production's newest: out of order"
t "an error is quoted, never the update notice" "$(s dry-run-error.txt)" "FAIL	the dry run didn't say: failed to connect to postgres: connection refused"
grep -q 'scripts/go-live/dry-run-status.sh' .github/workflows/production-readiness.yml; t "readiness uses it" "$?" "0"
exit $fail
