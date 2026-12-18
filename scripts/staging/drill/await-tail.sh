#!/usr/bin/env bash
# AUD-03. Refuse to POST until this exact runner has seen a GET with CPU.
set -euo pipefail
file=$1
url=$2
for attempt in {1..20}; do
  code=$(curl --silent --output /dev/null --max-time 5 --write-out '%{http_code}' "$url")
  [[ "$code" == 405 ]] || { echo "::error::Isolated handler unavailable"; exit 1; }
  sleep 3
  if grep -Fxq '{"ready":true}' "$file"; then
    echo "Tagged CPU probe observed before the first batch"
    exit 0
  fi
done
echo "::error::No tagged CPU probe. No synthetic batches started."
exit 1
