#!/usr/bin/env bash
# The staging slot gate for deploy.yml's e2e job: at most two pull-request runs use staging at once,
# in the order they started (AP-04, #27, 15 Dec).
# stdin: in-progress deploy.yml runs as [{id, run_started_at}]. ME: this run's id.
# Prints "go <others> <ahead>" or "wait <others> <ahead>".
#
# A run goes when fewer than two other runs started before it. Waiters count too, which is what makes
# it first come, first served, and the two that started first always go, so the queue can't lock.
# (On 14 Dec the gate also required fewer than two other runs in progress of any kind; with three
# waiters nobody ever saw that, and on 15 Dec six runs waited on each other.)
# run_started_at is when the latest attempt started, so a rerun of an old run queues behind runs
# already on staging instead of walking past them on its old id (Reviewer, 14 Dec).
set -euo pipefail
runs=$(cat)
me_start=$(echo "$runs" | jq -r "[.[] | select(.id == $ME) | .run_started_at][0] // \"9999\"")
others=$(echo "$runs" | jq "[.[] | select(.id != $ME)] | length")
ahead=$(echo "$runs" | jq --arg s "$me_start" \
  "[.[] | select(.id != $ME) | select(.run_started_at < \$s or (.run_started_at == \$s and .id < $ME))] | length")
if [ "${ahead:-2}" -lt 2 ]; then echo "go $others $ahead"; else echo "wait $others $ahead"; fi
