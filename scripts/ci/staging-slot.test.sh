#!/usr/bin/env bash
# AP-04 (#27, 15 Dec): the staging slot gate in deploy.yml. On 15 Dec six PR runs all sat at "Wait for
# a staging slot": the gate counted every other run in progress, waiters included, so no run ever saw
# fewer than two and the queue never moved. Each case gives the runs in progress and which one asks.
set -uo pipefail
gate="$(dirname "$0")/staging-slot.sh"
fail=0
check() { # title, ME, expected go|wait, runs JSON
  local got; got=$(echo "$4" | ME="$2" bash "$gate" | cut -d' ' -f1)
  if [ "$got" = "$3" ]; then echo "ok - $1"; else echo "not ok - $1 (got $got, want $3)"; fail=1; fi
}
six='[{"id":601,"run_started_at":"2026-12-15T08:02:43Z"},{"id":602,"run_started_at":"2026-12-15T08:02:50Z"},
      {"id":603,"run_started_at":"2026-12-15T08:03:26Z"},{"id":604,"run_started_at":"2026-12-15T08:05:32Z"},
      {"id":605,"run_started_at":"2026-12-15T08:09:55Z"},{"id":606,"run_started_at":"2026-12-15T08:14:39Z"}]'
check "AP-04 staging slot: six runs waiting, the one that started first goes" 601 go "$six"
check "AP-04 staging slot: six runs waiting, the second goes too" 602 go "$six"
check "AP-04 staging slot: six runs waiting, the third waits" 603 wait "$six"
check "AP-04 staging slot: six runs waiting, the newest waits" 606 wait "$six"
# A rerun keeps its run id but starts again: it queues behind runs already on staging (Reviewer, 14 Dec).
rerun='[{"id":500,"run_started_at":"2026-12-15T12:00:00Z"},{"id":700,"run_started_at":"2026-12-15T11:00:00Z"},
        {"id":701,"run_started_at":"2026-12-15T11:05:00Z"}]'
check "AP-04 staging slot: a rerun of an old run waits behind two runs already on staging" 500 wait "$rerun"
check "AP-04 staging slot: one other run on staging, this one goes" 701 go '[{"id":700,"run_started_at":"2026-12-15T11:00:00Z"},{"id":701,"run_started_at":"2026-12-15T11:05:00Z"}]'
check "AP-04 staging slot: alone, this one goes" 701 go '[{"id":701,"run_started_at":"2026-12-15T11:05:00Z"}]'
check "AP-04 staging slot: same start second, the lower id goes first" 801 wait '[{"id":800,"run_started_at":"2026-12-15T11:00:00Z"},{"id":799,"run_started_at":"2026-12-15T11:00:00Z"},{"id":801,"run_started_at":"2026-12-15T11:00:00Z"}]'
exit $fail
