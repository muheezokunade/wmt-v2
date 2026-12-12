#!/usr/bin/env bash
set -euo pipefail
origin=https://staging-test.wmt-v2.pages.dev
paths=(/ /about /how-it-works /rules /join/2027)
results=$(mktemp -d)
chrome=${CHROME_PATH:-$(command -v google-chrome)}
export CHROME_PATH="$chrome"
for i in "${!paths[@]}"; do
  url="$origin${paths[$i]}"
  # Refuse redirects before starting a browser, including redirects off staging.
  status=$(curl --silent --show-error --max-time 30 -o /dev/null -w '%{http_code}' "$url")
  if [[ "$status" != 200 ]]; then
    echo "Expected HTTP 200 on ${paths[$i]}; received $status." >&2
    exit 1
  fi
  npm exec --yes --package=lighthouse@13.7.0 -- lighthouse "$url" \
    --only-categories=performance,accessibility,best-practices,seo \
    --chrome-flags='--headless --no-sandbox --disable-dev-shm-usage' \
    --form-factor=mobile --throttling-method=simulate --output=json \
    --output-path="$results/$i.json" --quiet
done
node "$(dirname "$0")/lighthouse-report.mjs" "$results"
