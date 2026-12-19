#!/usr/bin/env bash
# AUD3-ACTIONLINT (#27, re-audit 2, 18 Dec): CI lints every workflow when one changes. Fails on main before AUD3-ACTIONLINT
# (no actionlint workflow) and passes after. Run in CI on every pull request. No pipefail: see production-readiness.test.sh.
set -u
cd "$(dirname "$0")/../.." || exit 1
wf=.github/workflows/actionlint.yml
fail=0
ok() { if eval "$2"; then echo "ok - $1"; else echo "not ok - $1"; fail=1; fi; }
code() { sed -E 's/(^|[[:space:]])#.*$//' "$wf"; }

ok "AUD3-ACTIONLINT: the workflow lint exists" '[ -f "$wf" ]'
ok "AUD3-ACTIONLINT: it runs on a pull request that changes a workflow" \
  'code | grep -A3 "^  pull_request:" | grep -q "'"'"'.github/workflows/\*\*'"'"'"'
ok "AUD3-ACTIONLINT: and on main when a workflow changes" \
  'code | grep -A4 "^  push:" | grep -q "'"'"'.github/workflows/\*\*'"'"'"'
ok "AUD3-ACTIONLINT: actionlint is a pinned release, checked against its published SHA-256" \
  'code | grep -q "actionlint/releases/download/v1\.7\.12/" && code | grep -qE "[0-9a-f]{64}  actionlint\.tar\.gz\" \| sha256sum -c -"'
ok "AUD3-ACTIONLINT: it proves it still catches the AUD2-10 bug, then lints every workflow" \
  'code | grep -q "scripts/ci/actionlint.sh scripts/ci/fixtures/actionlint-runner-in-job-env.yml" && code | grep -qE "run: bash scripts/ci/actionlint.sh$"'
ok "AUD3-ACTIONLINT: it can only read the repository" 'code | grep -qE "^  contents: read$" && ! code | grep -qE ": write$"'
ok "AUD3-ACTIONLINT: the only error it ignores is concurrency.queue" \
  '[ "$(grep -c -- "-ignore" scripts/ci/actionlint.sh)" = 1 ] && grep -q -- "-ignore '"'"'unexpected key \"queue\" for \"concurrency\" section'"'"'" scripts/ci/actionlint.sh'
if command -v actionlint >/dev/null; then
  ok "AUD3-ACTIONLINT: the fixture fails the lint" '! bash scripts/ci/actionlint.sh scripts/ci/fixtures/actionlint-runner-in-job-env.yml >/dev/null 2>&1'
  ok "AUD3-ACTIONLINT: every workflow passes the lint" 'bash scripts/ci/actionlint.sh >/dev/null 2>&1'
fi
exit $fail
