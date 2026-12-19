#!/usr/bin/env bash
# AUD3-RUNBOOK (re-audit 2, 18 Dec): docs/runbooks/go-live.md says what go-live really does, so a step isn't skipped
# or a real failure waved through on the day.
#   - step 2: the nightly clean-up now deletes job logs and pg_cron history older than 30 days (AUD2-07b);
#   - step 9: the watchdog's UptimeRobot keyword monitor, "state":"ok" (AUD2-02, uptime.md);
#   - step 10: which readiness rows are expected to fail before 1 Jan (payments), so any other failure is real;
#   - branch protection: "Type check, lint, test, build" and "Database gate" required on main.
set -u
doc=docs/runbooks/go-live.md
fail=0
ok() { if grep -qF -- "$2" "$doc"; then echo "ok - AUD3-RUNBOOK: $1"; else echo "not ok - AUD3-RUNBOOK: $1 (missing: $2)"; fail=1; fi; }
no() { if grep -qF -- "$2" "$doc"; then echo "not ok - AUD3-RUNBOOK: $1 (still says: $2)"; fail=1; else echo "ok - AUD3-RUNBOOK: $1"; fi; }
no "step 2 no longer says the clean-up is count-only" "A-06 prune and AUD-08 trim arrive count-only"
ok "step 2 says job logs and pg_cron history older than 30 days are deleted" "older than 30 days are deleted"
ok "step 9 sets up the watchdog keyword monitor" '`"state":"ok"`'
ok "step 9 points to uptime.md for it" "docs/runbooks/uptime.md"
ok "step 10 lists the rows expected to fail before 1 Jan" "Expected to fail until 1 Jan"
for r in "Secret PAYSTACK_SECRET_KEY" "Secret PAYSTACK_WEBHOOK_SECRET" "Paystack key" "Worker payments"; do ok "step 10 names $r as expected before 1 Jan" "\`$r\`"; done
ok "step 10 says any other failure is real" "Any other ❌ is real"
ok "a branch protection step requires CI" '"Type check, lint, test, build"'
ok "and the Database gate" '"Database gate"'
exit $fail
