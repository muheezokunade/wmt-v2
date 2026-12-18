#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
trace() {
  jq -nc --arg tag "$1" --argjson offset "$2" --argjson cpu "$3" \
    '{event:{request:{url:("https://wmt-notify/v1/drill/"+$tag+"/"+($offset|tostring)),method:"POST",headers:{private:"fixture"}}},cpuTimeMs:$cpu,outcome:"ok"}'
}
filter() { jq -c --arg tag 123 -f tail.jq; }
verify() { jq -es --argjson total 6 -f verify-tail.jq >/dev/null; }
pair=$( { trace 123 3 5; trace 123 0 0; trace 999 0 20; } | filter )
verify <<< "$pair"
if grep -q fixture <<< "$pair"; then exit 1; fi
for cpu in null 10 -1; do
  if { trace 123 0 1; trace 123 3 "$cpu"; } | filter | verify; then exit 1; fi
done
if head -1 <<< "$pair" | verify; then exit 1; fi
if printf '%s\n' "$pair" "$pair" | verify; then exit 1; fi
echo "Tag, redaction, exact CPU coverage and strict Free ceiling passed"

# AUD-03: only the current run's GET can arm the runner. No GET counts as a POST.
probe() { trace "$1" 0 "$2" | jq '.event.request.method="GET"'; }
[[ "$(probe 123 2 | filter)" == '{"ready":true}' ]]
[[ -z "$(probe 234 2 | filter)" ]]
[[ -z "$(probe 123 null | filter)" ]]
if { probe 123 2; trace 123 3 2; } | filter | verify; then exit 1; fi
echo "AUD-03 tagged tail readiness passed"
{ probe 123 2; trace 123 3 4; trace 123 0 9; } | filter | verify
for total in 80 1000; do
  jq -nc --argjson n "$total" 'range(0;$n;3) | {offset:.,cpuMs:9,ok:true}' |
    jq -es --argjson total "$total" -f verify-tail.jq >/dev/null
done
# Exercise the actual wait loop without a network or a clock.
curl() { printf '405'; }
sleep() { :; }
export -f curl sleep
if bash await-tail.sh /dev/null fixture >/dev/null; then exit 1; fi
bash await-tail.sh <(probe 123 2 | filter) fixture
curl() { printf '200'; }
export -f curl
if bash await-tail.sh <(probe 123 2 | filter) fixture >/dev/null; then exit 1; fi
