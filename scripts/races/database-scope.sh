#!/usr/bin/env bash
# AUD2-05. Checkout has the merge tree and its parents. For a multi-commit
# push the old tip may be outside the shallow clone. In doubt run everything.
set -euo pipefail
event=${1:-}
base=${2:-}
if [[ "$event" == pull_request || "$event" == push ]] &&
   [[ -n "$base" ]] && git rev-parse --verify --quiet "$base^{commit}" >/dev/null &&
   git diff --quiet --no-renames "$base" HEAD -- supabase/ scripts/races/ .github/workflows/race-tests.yml; then
  echo false
else
  echo true
fi
