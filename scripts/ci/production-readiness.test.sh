#!/usr/bin/env bash
# AUD2-10 (#27, 18 Dec): production-readiness.yml checks production and must never change it. Fails on main before
# AUD2-10 (the workflow doesn't exist) and passes after. Run in CI on every pull request.
# No pipefail: in `code | grep -q x`, grep stops at the first match and sed can then die of SIGPIPE. With pipefail
# that made a found line look like a failure, so a check flaked (about 1 run in 10) and a `! code | grep -q` guard
# could pass with the forbidden line present. Each pipeline's result is its last grep's, which is what is meant.
set -u
cd "$(dirname "$0")/../.." || exit 1
wf=.github/workflows/production-readiness.yml
fail=0
ok() { if eval "$2"; then echo "ok - $1"; else echo "not ok - $1"; fail=1; fi; }
# The workflow without its comments, so a word in an explanation can't hide or fake a command.
code() { sed -E 's/(^|[[:space:]])#.*$//' "$wf"; }

ok "AUD2-10: the production readiness workflow exists" '[ -f "$wf" ]'
ok "AUD2-10: it runs only by hand" '[ "$(code | grep -cE "^on:|^  workflow_dispatch:|^  (push|pull_request|schedule|workflow_run|issues):")" = 2 ]'
ok "AUD2-10: only from main" 'code | grep -q "if: github.ref == '"'"'refs/heads/main'"'"'"'
ok "AUD2-10: in the production environment, so Muheez approves each run (in private mode, where there are no environments, the CI-PRIVATE guard instead)" \
  'code | grep -qE "^    environment: production$" || { code | grep -qF "    environment: \${{ vars.CI_MODE != '"'"'private'"'"' && '"'"'production'"'"' || '"'"''"'"' }}" && code | grep -q "Private mode: production only from main, started by muheezokunade"; }'
ok "AUD2-10: it can only read the repository" 'code | grep -qE "^  contents: read$" && ! code | grep -qE "contents: write|: write$"'
ok "AUD2-10: no migration is applied: db push only as a dry run" \
  '! code | grep -E "db push" | grep -vq -- "--dry-run" && ! code | grep -qE "migration (up|repair)|db reset"'
ok "AUD2-10: nothing is deployed" '! code | grep -qiE "wrangler[@ 0-9.]* (deploy|secret|publish)|wrangler-action|pages deploy|functions deploy"'
ok "AUD2-10: no sign-in setting is changed (auth-config health only)" \
  '! code | grep -qE "auth-config\.mjs (apply|check)" && code | grep -q "auth-config.mjs health"'
ok "AUD2-10: no backup is uploaded or downloaded, only listed" '! code | grep -qE "r2\.sh (put|get)" && code | grep -q "r2.sh latest"'
ok "AUD2-10: only GET requests: no -X, -d, --data, --upload-file or -T" \
  '! code | grep -E "curl " | grep -qE -- " -X | -d | --data| --upload-file| -T | -F "'
ok "AUD2-10: no SQL is run against production" '! code | grep -qE "(^|[[:space:]])psql "'
ok "AUD2-10: no secret is echoed: secrets are only tested with -n" '! code | grep -E "echo|printf" | grep -qE "secrets\.|\\\$S_[A-Z]"'
ok "AUD2-10: the Paystack key is never printed, only its kind" '! code | grep -E "row|echo" | grep -q "PAYSTACK_SECRET_KEY\""'
ok "AUD2-10: it ends with the pass/fail table, and fails if any check failed" \
  'code | grep -q "### Production readiness" && code | grep -q "readiness check(s) failed"'

ok "AUD2-10b: no job or workflow env uses the runner context (GitHub refuses to start the run)" \
  '! awk '"'"'/^(  |    )env:$/{e=1; next} e && /^(  |    )[a-z]/{e=0} e'"'"' "$wf" | grep -q "runner\."'
ok "AUD2-10b: the table's path is set before the first check writes to it" \
  '[ "$(code | grep -n "READINESS_TABLE=\$RUNNER_TEMP" | cut -d: -f1)" -lt "$(code | grep -n "1. The production project" | cut -d: -f1)" ]'

# The row helper: what the table is made of.
t=$(mktemp); trap 'rm -f "$t"' EXIT
READINESS_TABLE="$t" bash scripts/go-live/readiness-row.sh "A check" PASS "fine" >/dev/null
READINESS_TABLE="$t" bash scripts/go-live/readiness-row.sh "B check" FAIL "broken" >/dev/null
ok "AUD2-10: the row helper writes one row per check" '[ "$(wc -l < "$t")" = 2 ] && grep -q "$(printf "B check\tFAIL\tbroken")" "$t"'
ok "AUD2-10: the row helper refuses anything but PASS, FAIL or WARN" '! READINESS_TABLE="$t" bash scripts/go-live/readiness-row.sh x MAYBE y 2>/dev/null'

exit $fail
