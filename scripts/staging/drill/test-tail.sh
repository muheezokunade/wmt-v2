#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
trace() {
  jq -nc --arg tag "$1" --argjson offset "$2" --argjson cpu "$3" \
    '{event:{request:{url:("https://wmt-notify/v1/drill/"+$tag+"/"+($offset|tostring)),method:"POST",headers:{private:"fixture"}}},cpuTimeMs:$cpu,outcome:"ok"}'
}
filter() { jq -c --arg tag 123 -f tail.jq; }
verify() { jq -es --argjson total 8 -f verify-tail.jq >/dev/null; }
pair=$( { trace 123 4 5; trace 123 0 0; trace 999 0 20; } | filter )
verify <<< "$pair"
if grep -q fixture <<< "$pair"; then exit 1; fi
for cpu in null 10 -1; do
  if { trace 123 0 1; trace 123 4 "$cpu"; } | filter | verify; then exit 1; fi
done
if head -1 <<< "$pair" | verify; then exit 1; fi
if printf '%s\n' "$pair" "$pair" | verify; then exit 1; fi
echo "Tag, redaction, exact CPU coverage and strict Free ceiling passed"
