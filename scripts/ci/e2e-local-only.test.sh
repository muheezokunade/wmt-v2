#!/usr/bin/env bash
# AP-04 (#27, 15 Dec): the browser tests run only against a Supabase inside the runner (e2e-local.yml),
# never against staging, and that run still gives the Reviewer the result comment and the screenshots.
# Fails on main before AP-04's last step (deploy.yml's staging e2e job) and passes after it.
# No pipefail: grep -q stops at its first match, and awk, cut off while still writing, would then fail the whole check
# (or, in a check that starts with !, hide a real match).
set -u
cd "$(dirname "$0")/../.." || exit 1
local_wf=.github/workflows/e2e-local.yml
fail=0
ok() { if eval "$2"; then echo "ok - $1"; else echo "not ok - $1"; fail=1; fi; }

# Job blocks of a workflow: the lines from "  <job>:" to the next job (two-space keys under jobs:).
job() { awk -v j="$2" '/^jobs:/{in_jobs=1; next} in_jobs && /^  [A-Za-z0-9_-]+:/{on=($0=="  " j ":")} in_jobs && on' "$1"; }

# The one exception, G-15 speed (#27, 15 Dec): reader-speed.yml times the Qur'an reader on staging (the
# Reviewer asked for staging timings) with one synthetic member and one browser, no test suite, and only
# one run on staging at a time. It is held to that below.
speed_wf=.github/workflows/reader-speed.yml
# The second, the UI check (#27, 18 Dec): Muheez asked for every page at 390 px on staging with the looks on. It is held
# to the same rules: no test suite, one synthetic member, one run at a time on staging.
ui_wf=.github/workflows/ui-check-staging.yml
# The third, the regression walk (#27, Reviewer 18 Dec): switched-off features stay hidden on staging, as a synthetic
# member and admin. Same rules, and it waits in the UI check's queue, so it never runs beside it.
walk_wf=.github/workflows/regression-walk.yml
others=$(grep -l -E 'npx playwright test|e2e/setup-member\.(mjs|sql)' .github/workflows/*.yml | grep -v -x -e "$local_wf" -e "$speed_wf" -e "$ui_wf" -e "$walk_wf" | tr '\n' ' ')
ok "AP-04: no workflow but e2e-local.yml runs the browser tests or makes the e2e member (found: ${others:-none})" '[ -z "$others" ]'
stack=.github/actions/e2e-local-stack/action.yml
ok "AP-04: the local e2e run and its shared setup hold no secret and no environment" \
  '! grep -q -E "secrets\.|^    environment:" "$local_wf" "$stack"'
ok "URGENT-CI: only e2e-local.yml uses the shared setup that makes the e2e member" \
  '[ -z "$(grep -l "e2e-local-stack" .github/workflows/*.yml | grep -v -x -e "$local_wf")" ]'
# URGENT-CI (#27, 22 Dec): the comment and the screenshots are their own workflow, started when a browser run ends, so
# an upload never keeps a finished run "pending" or holds up the next push.
report_wf=.github/workflows/e2e-report.yml
ok "AP-04: the local e2e run comments its result on the pull request (<!-- wmt-e2e -->)" \
  'job "$report_wf" report | grep -q "<!-- wmt-e2e -->"'
ok "AP-04: the local e2e run publishes its screenshots to the e2e-screens branch" \
  'job "$report_wf" report | grep -q "git push -q origin e2e-screens"'
ok "AP-04: the job holding the write token checks out and runs none of the pull request's code" \
  'job "$report_wf" report | grep -q "contents: write" && ! job "$report_wf" report | grep -q -E "actions/checkout|npm |npx "'
ok "URGENT-CI: the report starts when a browser run ends, not as a job inside it" \
  'grep -q "workflows: \[\"End-to-end (local Supabase)\"\]" "$report_wf" && [ -z "$(job "$local_wf" report)" ]'
ok "URGENT-CI: a newer result for the same pull request replaces one still waiting, and nothing queues across pull requests" \
  'grep -q "^  cancel-in-progress: true$" "$report_wf" && ! grep -q "e2e-screens-branch" "$report_wf" "$local_wf"'
looks_wf=.github/workflows/th01-states.yml
pics_wf=.github/workflows/th01-pictures.yml
ok "URGENT-CI: the TH-01 captures start when its run ends, not as a job inside it, and keep their own folder" \
  'grep -q "workflows: \\[\"TH-01 states and browsers (local)\"\\]" "$pics_wf" && [ -z "$(job "$looks_wf" pictures)" ] && grep -q "pr-\$PR-looks" "$pics_wf"'
ok "URGENT-CI: the TH-01 captures leave out the off and Plain pictures, and run none of the pull request's code" \
  'grep -q "! -name .\*-off.png. ! -name .\*-plain.png." "$pics_wf" && ! grep -q -E "actions/checkout|npm |npx " "$pics_wf"'
ok "URGENT-CI: nothing waits on one queue shared by every pull request" '! grep -l "e2e-screens-branch" .github/workflows/*.yml >/dev/null'
ok "AP-04: the local e2e run can only read the repository" \
  '! grep -q -E "contents: write|pull-requests: write" "$local_wf"'
# URGENT-CI (Reviewer, #27 22 Dec): the suite runs in parts, each with its own local Supabase. The required check keeps its
# name, passes only when every part has, and fails if the joined report has fewer or more tests than the whole suite.
ok "URGENT-CI: the browser tests run in three parts, each with its own local Supabase" \
  'job "$local_wf" browser | grep -q -- "--shard=\"\$PART/\$PARTS\"" && job "$local_wf" browser | grep -q "part: \[1, 2, 3\]" && job "$local_wf" browser | grep -q "uses: ./.github/actions/e2e-local-stack" && grep -q "supabase start" "$stack"'
ok "URGENT-CI: TH-01's signed-in comparison runs in a job of its own" \
  'job "$local_wf" pictures | grep -q "node scripts/looks/check.mjs" && ! job "$local_wf" browser | grep -q "scripts/looks/check.mjs"'
ok "URGENT-CI: the required check keeps its name and passes only when every part has" \
  'job "$local_wf" e2e | grep -q "name: End-to-end on a local Supabase (390, 820, 1440)" && job "$local_wf" e2e | grep -q "needs: \[scope, browser, pictures\]" && job "$local_wf" e2e | grep -q "\[ \"\$BROWSER\" = success \] && \[ \"\$PICTURES\" = success \]"'
ok "URGENT-CI: the joined report must have as many tests as the whole suite lists" \
  'job "$local_wf" browser | grep -q "playwright test --list" && job "$local_wf" e2e | grep -q "sum === all && ran === all"'
ok "URGENT-CI: the artifact e2e-report.yml reads still comes from the required check" \
  'job "$local_wf" e2e | grep -q "name: e2e-local-\${{ github.event.pull_request.head.sha || github.sha }}"'
ok "AP-04: the reader speed check runs no test suite, and one run at a time on staging" \
  '[ ! -f "$speed_wf" ] || { ! grep -q "playwright test" "$speed_wf" && grep -q "^  group: reader-speed-staging$" "$speed_wf" && grep -q "^  cancel-in-progress: false$" "$speed_wf"; }'
ok "UI check: the staging UI check runs no test suite, and one run at a time on staging" \
  '[ ! -f "$ui_wf" ] || { ! grep -q "playwright test" "$ui_wf" && job "$ui_wf" check | grep -q "^      group: ui-check-staging$" && job "$ui_wf" check | grep -q "^      cancel-in-progress: false$" && job "$ui_wf" check | grep -q "^      queue: max$"; }'
ok "Regression walk: runs no test suite, and waits in the UI check's queue on staging" \
  '[ ! -f "$walk_wf" ] || { ! grep -q "playwright test" "$walk_wf" && job "$walk_wf" check | grep -q "^      group: ui-check-staging$" && job "$walk_wf" check | grep -q "^      cancel-in-progress: false$" && job "$walk_wf" check | grep -q "^      queue: max$"; }'
# A prose-only PR has no node_modules. Every job that runs Playwright tests is skipped for one, as a whole.
playwright_scope() {
  local j
  for j in $(awk '/^jobs:/{on=1; next} on && /^  [A-Za-z0-9_-]+:$/{sub(/:$/, ""); sub(/^  /, ""); print}' "$local_wf"); do
    if job "$local_wf" "$j" | grep -q "npx playwright test"; then
      job "$local_wf" "$j" | grep -q "^    if: needs.scope.outputs.prose != 'true'$" || return 1
    fi
  done
}
ok "CI-TRIM: every job that runs Playwright tests is skipped on prose-only PRs" playwright_scope
exit $fail
