#!/usr/bin/env bash
# CI-PRIVATE (#27, Reviewer 18 Dec 5:05pm): in private mode the gates marked "# CI-PRIVATE: gate on main" skip pull requests
# and run once on the merge to main instead. This finds which of them the merge touched, by each one's own pull_request
# paths, and starts them on main (workflow_dispatch). Run by .github/workflows/gates-on-main.yml.
# Usage: gates-on-main.sh <before-sha> <after-sha>   DRY_RUN=1 lists them without starting anything.
set -u
cd "$(dirname "$0")/../.." || exit 1
before=${1:?before sha}; after=${2:?after sha}

# The pull_request paths of a workflow: the "- 'x'" lines under "  pull_request:" / "    paths:".
pr_paths() {
  awk '
    /^  pull_request:/ { pr = 1; next }
    pr && /^    paths:/ { paths = 1; next }
    pr && paths && /^      - / { sub(/^      - /, ""); gsub(/^["'"'"']|["'"'"']$/, ""); print; next }
    pr && /^  [a-z]/ { exit }
    paths && /^    [a-z]/ { exit }
  ' "$1"
}

# A brand-new branch has no "before" (all zeros): count every file in the merge as changed.
if [[ "$before" =~ ^0+$ ]] || ! git cat-file -e "$before^{commit}" 2>/dev/null; then
  changed() { git ls-tree -r --name-only "$after" -- "$@"; }
else
  changed() { git diff --name-only "$before" "$after" -- "$@"; }
fi

started=0
for wf in .github/workflows/*.yml; do
  grep -q '^# CI-PRIVATE: gate on main' "$wf" || continue
  specs=()
  while IFS= read -r p; do [ -n "$p" ] && specs+=(":(glob)$p"); done < <(pr_paths "$wf")
  [ "${#specs[@]}" -gt 0 ] || { echo "::error::$wf has no pull_request paths"; exit 1; }
  hit=$(changed "${specs[@]}" | head -1)
  [ -n "$hit" ] || continue
  name=$(basename "$wf")
  echo "$name (changed: $hit)"
  if [ "${DRY_RUN:-}" != 1 ]; then
    gh workflow run "$name" --ref main || { echo "::error::couldn't start $name"; exit 1; }
    [ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "- started \`$name\` (changed: \`$hit\`)" >> "$GITHUB_STEP_SUMMARY"
  fi
  started=$((started + 1))
done
echo "$started gate(s) for this merge."
