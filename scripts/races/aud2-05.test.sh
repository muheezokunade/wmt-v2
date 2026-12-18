#!/usr/bin/env bash
# AUD2-05: a required check must exist even when no database files changed.
set -euo pipefail
workflow=.github/workflows/race-tests.yml
grep -qx '    name: Database gate' "$workflow" || { echo 'AUD2-05: missing Database gate'; exit 1; }
if grep -Eq '^    paths(-ignore)?:' "$workflow"; then exit 1; fi
grep -qx '  pull_request:' "$workflow"
grep -Fxq '    branches: [main]' "$workflow"
grep -Fq 'supabase test db' "$workflow"
grep -Fq 'bash scripts/races/run.sh' "$workflow"
scope="$PWD/scripts/races/database-scope.sh"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
git init -q
git config user.name fixture
git config user.email fixture@example.test
git commit -qm initial --allow-empty
base=$(git rev-parse HEAD)
check() {
  actual=$(bash "$scope" "$1" "$2")
  [[ "$actual" == "$3" ]] || { echo "AUD2-05: expected $3, got $actual"; exit 1; }
}
mkdir -p docs supabase/tests/database scripts/races
echo prose > docs/a.md
git add docs && git commit -qm prose
check pull_request "$base" false
check push "$base" false
check workflow_dispatch "$base" true
check push unknown true
for path in supabase/config.toml supabase/tests/database/a.sql scripts/races/run.sh; do
  old=$(git rev-parse HEAD)
  touch "$path"
  git add "$path" && git commit -qm change
  check pull_request "$old" true
  check push "$base" true
  git mv "$path" docs/moved
  git commit -qm move
  check pull_request HEAD^ true
  git rm -q docs/moved && git commit -qm remove
done
echo 'AUD2-05 passed: required gate, prose, manual, unknown base, multi-commit pushes, changes and renames'
