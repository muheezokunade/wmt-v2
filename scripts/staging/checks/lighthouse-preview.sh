#!/usr/bin/env bash
set -euo pipefail
origin="${PREVIEW_URL:?Staging preview required}"
# Only PR preview deployments; never the production Pages origin or arbitrary URLs.
if [[ ! "$origin" =~ ^https://[a-z0-9-]+\.wmt-v2\.pages\.dev/?$ ]]; then
  echo 'Expected a WMT staging preview origin' >&2; exit 1
fi
origin=${origin%/}
paths=(/ /about /how-it-works /rules /join/2027)
results=$(mktemp -d)
export CHROME_PATH="${CHROME_PATH:-$(command -v google-chrome)}"
for i in "${!paths[@]}"; do
  url="$origin${paths[$i]}"
  status=$(curl --silent --show-error --max-time 30 -o /dev/null -w '%{http_code}' "$url")
  [[ "$status" == 200 ]] || { echo "Unexpected HTTP $status for ${paths[$i]}"; exit 1; }
  npm exec --yes --package=lighthouse@13.7.0 -- lighthouse "$url" \
    --only-categories=performance,accessibility,best-practices,seo \
    --chrome-flags='--headless --no-sandbox --disable-dev-shm-usage' \
    --form-factor=mobile --throttling-method=simulate --output=json \
    --output-path="$results/$i.json" --quiet
done
node scripts/staging/checks/lighthouse-preview-report.mjs "$origin" "$results"
