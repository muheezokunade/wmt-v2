#!/usr/bin/env bash
# SALAH-QUEUE: Cloudflare's own count for the staging queue while the 150 drill runs, as the live tail drops lines in a burst
# ("sampling mode"). Reads only; prints numbers only, never an error's text.
#   queue-count.sh watch    how many messages are waiting, twice a second for a minute: {"at":ms,"waiting":n}
#   queue-count.sh totals   afterwards, what became of them since $SINCE (ms): needs Account Analytics (Read) on the key
set -uo pipefail
api=https://api.cloudflare.com/client/v4
ask() { curl -sS --max-time 10 -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" "$@" 2>/dev/null; }
id=$(ask "$api/accounts/${CLOUDFLARE_ACCOUNT_ID}/queues?per_page=100" | jq -r '[.result[]? | select(.queue_name == "wmt-salah-runs-staging") | .queue_id][0] // empty' 2>/dev/null)
[[ "$id" =~ ^[0-9a-f]{32}$ ]] || { echo '{"count":"no queue id"}'; exit 0; }
case "${1:-}" in
  watch)
    for _ in $(seq 120); do
      at=$(date +%s%3N)
      ask "$api/accounts/${CLOUDFLARE_ACCOUNT_ID}/queues/$id/metrics" |
        jq -c --argjson at "$at" '{at: $at, waiting: ((.result.backlog_count | numbers) // null), code: ([.errors[]?.code][0])}' 2>/dev/null || echo "{\"at\":$at,\"waiting\":null}"
      sleep 0.3
    done ;;
  totals)
    from=$(date -u -d "@$((SINCE / 1000 - 5))" +%FT%TZ); to=$(date -u +%FT%TZ)
    jq -n --arg a "$CLOUDFLARE_ACCOUNT_ID" --arg q "$id" --arg from "$from" --arg to "$to" '{query: "query($a:string!,$q:string!,$from:Time!,$to:Time!){viewer{accounts(filter:{accountTag:$a}){queueMessageOperationsAdaptiveGroups(limit:100,filter:{queueId:$q,datetime_geq:$from,datetime_leq:$to}){count dimensions{actionType outcome} avg{lagTime retryCount}} workersInvocationsAdaptive(limit:100,filter:{scriptName:\"wmt-notify-staging\",datetime_geq:$from,datetime_leq:$to}){sum{requests errors subrequests} quantiles{cpuTimeP50 cpuTimeP99} dimensions{status}}}}}", variables: {a: $a, q: $q, from: $from, to: $to}}' |
      ask -H 'Content-Type: application/json' --data @- "$api/graphql" |
      jq -c '{totals: .data.viewer.accounts[0], refused: ((.errors // []) | length)}' 2>/dev/null || echo '{"totals":null}' ;;
esac
