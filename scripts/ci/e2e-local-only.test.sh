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
ok "AP-04: the local e2e job holds no secret and no environment" \
  '! job "$local_wf" e2e | grep -q -E "secrets\.|^    environment:"'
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
ok "AP-04: the local e2e job can only read the repository" \
  '! job "$local_wf" e2e | grep -q -E "contents: write|pull-requests: write"'
ok "AP-04: the reader speed check runs no test suite, and one run at a time on staging" \
  '[ ! -f "$speed_wf" ] || { ! grep -q "playwright test" "$speed_wf" && grep -q "^  group: reader-speed-staging$" "$speed_wf" && grep -q "^  cancel-in-progress: false$" "$speed_wf"; }'
ok "UI check: the staging UI check runs no test suite, and one run at a time on staging" \
  '[ ! -f "$ui_wf" ] || { ! grep -q "playwright test" "$ui_wf" && job "$ui_wf" check | grep -q "^      group: ui-check-staging$" && job "$ui_wf" check | grep -q "^      cancel-in-progress: false$" && job "$ui_wf" check | grep -q "^      queue: max$"; }'
ok "Regression walk: runs no test suite, and waits in the UI check's queue on staging" \
  '[ ! -f "$walk_wf" ] || { ! grep -q "playwright test" "$walk_wf" && job "$walk_wf" check | grep -q "^      group: ui-check-staging$" && job "$walk_wf" check | grep -q "^      cancel-in-progress: false$" && job "$walk_wf" check | grep -q "^      queue: max$"; }'
# A prose-only PR has no node_modules. Every Playwright step needs the same guard as npm ci.
playwright_scope() {
  job "$local_wf" e2e | awk -v guard="        if: steps.scope.outputs.prose != 'true'" '
    /^      - / { guarded = 0 }
    $0 == guard { guarded = 1 }
    /npx playwright test/ { if (!guarded) exit 1 }
  '
}
ok "CI-TRIM: every Playwright test step follows dependency setup on prose-only PRs" playwright_scope
exit $fail
