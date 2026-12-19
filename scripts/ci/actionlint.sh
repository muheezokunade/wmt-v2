#!/usr/bin/env bash
# AUD3-ACTIONLINT (#27, re-audit 2, 18 Dec): lint every workflow the way GitHub reads it, so a workflow GitHub would
# refuse to start fails its pull request instead (AUD2-10's `${{ runner.temp }}` in a job env, fixed in #569, is the
# example in scripts/ci/fixtures/actionlint-runner-in-job-env.yml).
#   - Shell and Python inside `run:` aren't linted here (-shellcheck= -pyflakes=): this check is about the workflow files.
#   - `concurrency.queue` is ignored: GitHub accepts it (the staging queues use it), and actionlint 1.7.12 doesn't know it yet.
# Usage: bash scripts/ci/actionlint.sh [files...]   (default: every .github/workflows/*.yml)
set -u
cd "$(dirname "$0")/../.." || exit 1
if [ "$#" -eq 0 ]; then set -- .github/workflows/*.yml .github/workflows/*.yaml; fi
files=(); for f in "$@"; do [ -f "$f" ] && files+=("$f"); done
exec actionlint -shellcheck= -pyflakes= \
  -ignore 'unexpected key "queue" for "concurrency" section' \
  "${files[@]}"
