#!/usr/bin/env bash
set -euo pipefail
origin=https://staging-test.wmt-v2.pages.dev
paths=(/ /about /how-it-works /rules /join/2027)
results=$(mktemp -d)
chrome=${CHROME_PATH:-$(command -v google-chrome)}
export CHROME_PATH="$chrome"
preview=${1:-}
preview=${preview%/}
if [[ -n "$preview" && ! "$preview" =~ ^https://[a-z0-9-]+\.wmt-v2\.pages\.dev$ ]]; then
  echo "Expected a WMT preview" >&2
  exit 1
fi

audit() {
  local url=$1 name=$2
  # Refuse redirects before starting a browser, including redirects off staging.
  status=$(curl --silent --show-error --max-time 30 -o /dev/null -w '%{http_code}' "$url")
  if [[ "$status" != 200 ]]; then
    echo "Expected HTTP 200 on $name; received $status." >&2
    exit 1
  fi
  npm exec --yes --package=lighthouse@13.7.0 -- lighthouse "$url" \
    --only-categories=performance,accessibility,best-practices,seo \
    --chrome-flags='--headless --no-sandbox --disable-dev-shm-usage' \
    --form-factor=mobile --throttling-method=simulate --output=json \
    --output-path="$results/$name.json" --quiet
}

# Each invocation starts a new browser. Keep the first sample in the five-page report.
# For a PR comparison, alternate which host goes first within each pair.
audit "$origin/" staging0
cp "$results/staging0.json" "$results/0.json"
if [[ -n "$preview" ]]; then
  audit "$preview/" preview0
  audit "$preview/" preview1
fi
audit "$origin/" staging1
audit "$origin/" staging2
if [[ -n "$preview" ]]; then audit "$preview/" preview2; fi
for i in 1 2 3 4; do
  audit "$origin${paths[$i]}" "$i"
done
node "$(dirname "$0")/lighthouse-report.mjs" "$results" "$preview"
