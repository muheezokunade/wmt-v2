#!/usr/bin/env bash
# F-02 step 2 drill (#478) on STAGING: seed the synthetic reminders, then once a minute start the staging
# notify Worker's extra run 1 (POST /v1/drain, which starts runs 2 and 3 itself when its claim is full),
# until the drill's reminders are all out or MINUTES have passed. Before every start it checks that no
# reminder for a real device could be claimed (f02-guard.sql), and stops if one could.
# Needs DB_URL, SUPABASE_SERVICE_KEY (masked), NOTIFY_URL, SINK_URL; optional TAG, TOTAL, ACCOUNTS, MINUTES.
set -euo pipefail
shopt -s inherit_errexit
cd "$(dirname "$0")"
: "${DB_URL:?}" "${SUPABASE_SERVICE_KEY:?}" "${NOTIFY_URL:?}" "${SINK_URL:?}"
TAG="${TAG:-$(date -u +%Y%m%d%H%M)}"; TOTAL="${TOTAL:-80}"; ACCOUNTS="${ACCOUNTS:-50}"; MINUTES="${MINUTES:-95}"
case "$NOTIFY_URL$SINK_URL" in *production*) echo "::error::Staging only."; exit 1 ;; esac
q() { psql "$DB_URL" -X -qAt -v ON_ERROR_STOP=1 "$@"; }

# Before #478 the fallback returned HTTP 200 for every unknown path, even POST.
# Refuse to seed a queue that cannot be drained.
code=$(curl -sS --max-time 15 -o /dev/null -w '%{http_code}' "$NOTIFY_URL/v1/drain")
[ "$code" = 405 ] || { echo "::error::Missing staging drain route (GET returned $code). Nothing seeded."; exit 1; }

echo "== The fake push service answers"
curl -fsS --max-time 15 "$SINK_URL/v1/health" >/dev/null || { echo "::error::The fake push service doesn't answer at $SINK_URL"; exit 1; }

echo "== No real device can get a drill push"
due=$(q -v sink="$SINK_URL" -f f02-guard.sql)
[ "$due" = 0 ] || { echo "::error::$due reminders for real devices are due now, so the drill won't start. Try again later."; exit 1; }

echo "== Seed: $TOTAL urgent drill reminders across up to $ACCOUNTS qa-proof accounts (tag $TAG)"
keys=$(node -e '
  const { generateKeyPairSync, randomBytes } = require("node:crypto");
  const { publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" });
  const raw = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]);
  process.stdout.write(raw.toString("base64url") + " " + randomBytes(16).toString("base64url"));')
psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v sink="$SINK_URL" -v p256dh="${keys% *}" -v auth="${keys#* }" \
  -v tag="$TAG" -v total="$TOTAL" -v accounts="$ACCOUNTS" -f f02-seed.sql

token=$(S="$SUPABASE_SERVICE_KEY" node -e 'process.stdout.write(require("node:crypto").createHash("sha256").update("wmt-notify-drain:" + process.env.S).digest("hex"))')
if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::add-mask::$token"; fi

stopped=""
echo "== Start extra run 1 each minute (it starts runs 2 and 3 when its claim is full)"
for minute in $(seq 1 "$MINUTES"); do
  left=$(q -v tag="$TAG" -f f02-queued.sql)
  [ "$left" = 0 ] && { echo "All drill reminders are out after $((minute - 1)) minute(s)."; break; }
  if [ "$minute" -gt 1 ]; then   # the first push to the fake service decides whether a Worker can reach it
    counts=$(q -c "select count(*) filter (where push_status = 'sent') || ' ' || count(*) filter (where push_status = 'failed')
                     from public.notifications where dedupe_key like 'drill:f02:${TAG}:%'")
    if [ "${counts% *}" = 0 ] && [ "${counts#* }" != 0 ]; then
      stopped="The notify Worker couldn't deliver to the fake push service (${counts#* } failed, 0 sent), so the drill stopped."; break
    fi
  fi
  due=$(q -v sink="$SINK_URL" -f f02-guard.sql)
  [ "$due" = 0 ] || { stopped="$due reminders for real devices became due, so the drill stopped."; break; }
  tick=$SECONDS
  started=$(date -u +%H:%M:%S)
  reply=$(curl -sS --max-time 60 -X POST -H "x-notify-drain: $token" -H 'x-notify-hop: 1' -w ' HTTP %{http_code}' "$NOTIFY_URL/v1/drain" || true)
  echo "minute $minute ($started UTC): $left left; HTTP ${reply##*HTTP }"
  if grep -Eq '"mode": ?"dry-run"' <<< "$reply"; then stopped="Sending is off on staging (NOTIFY_SEND or the VAPID keys), so nothing was sent."; break; fi
  case "$reply" in *'HTTP 200') ;; *) stopped="Run 1 didn't answer 200, so the drill stopped."; break ;; esac
  # Keep the starts a minute apart, including the time spent sending.
  elapsed=$((SECONDS - tick))
  if ((elapsed < 60)); then sleep $((60 - elapsed)); fi
done

echo "== Report"
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -v tag="$TAG" -f f02-report.sql | tee drill-report.txt
echo "The drill's $TOTAL reminders and its fake-push devices stay on staging (tag $TAG); deleting them needs Muheez's yes."
if [ -n "$stopped" ]; then echo "::error::$stopped"; exit 1; fi
sent=$(q -c "select count(*) from public.notifications where dedupe_key like 'drill:f02:${TAG}:%' and push_status = 'sent'")
[ "$sent" = "$TOTAL" ] || { echo "::error::Only $sent of $TOTAL delivered"; exit 1; }
