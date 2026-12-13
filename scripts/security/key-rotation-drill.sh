#!/usr/bin/env bash
# F-19 staging drill: rotate the Supabase secret key that the staging Workers use, with no downtime,
# and show that the revoked key is refused. Approved on #27 (Reviewer, 10:50 Lagos, 13 Dec) and by
# Muheez ("Run the drill", 13 Dec). Runbook: docs/runbooks/credential-rotation.md (#321).
#
# Staging only. It never prints a key: every value is masked the moment it is read, and lives only in
# shell variables and private temp files. The JWT secret is never touched, so nobody is signed out.
#
# Steps
#   0. Note which keys exist (names and types only) and the key the deploys give the Workers.
#   1. Mint drill key A and move the three Workers that use a service key (notify, payments,
#      registration) onto it. Health check. On failure: back to the deploy key, delete A, stop.
#   2. Mint drill key B and move the Workers onto it. Health check. On failure: back to A, delete B, stop.
#   3. Revoke A. Wait until A gets 401. B still gets 200, and every Worker still passes.
#   4. Put staging back the way the deploys expect (the deploy key), health check, revoke B, check B
#      gets 401, and check the key list is the same as at the start.
#   Through all of it a background check calls the payments Worker's health route every 5 seconds;
#   any failed call counts as downtime and fails the drill.
#
# Needs: PROJECT_REF, SUPABASE_ACCESS_TOKEN, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID.
set -uo pipefail

PRODUCTION_REF=hnrqxljywcecfucvtyrh
: "${PROJECT_REF:?PROJECT_REF is not set}"
: "${SUPABASE_ACCESS_TOKEN:?SUPABASE_ACCESS_TOKEN is not set}"
: "${CLOUDFLARE_API_TOKEN:?CLOUDFLARE_API_TOKEN is not set}"
: "${CLOUDFLARE_ACCOUNT_ID:?CLOUDFLARE_ACCOUNT_ID is not set}"
if [ "$PROJECT_REF" = "$PRODUCTION_REF" ]; then
  echo "::error::This drill runs on staging only."
  exit 1
fi

API="https://api.supabase.com/v1/projects/${PROJECT_REF}"
URL="https://${PROJECT_REF}.supabase.co"
TAG="${GITHUB_RUN_ID:-local}"
WORKERS=(notify payments registration)
WRANGLER=(npx --yes "wrangler@${WRANGLER_VERSION:-4.170.0}")
TMP="${RUNNER_TEMP:-/tmp}/key-drill.$$"
SUMMARY="${GITHUB_STEP_SUMMARY:-/dev/null}"
mkdir -p "$TMP" && chmod 700 "$TMP"
MONITOR_PID=""
cleanup() {
  [ -n "$MONITOR_PID" ] && kill "$MONITOR_PID" 2>/dev/null
  rm -rf "$TMP"
}
trap cleanup EXIT

step() { echo "::group::$*"; }
done_step() { echo "::endgroup::"; }
log() { echo "$*"; echo "- $*" >>"$SUMMARY"; }
fail() { echo "::error::$*"; echo "- **Failed:** $*" >>"$SUMMARY"; exit 1; }
mask() { [ -n "$1" ] && echo "::add-mask::$1"; }

# --- Supabase Management API -------------------------------------------------------------------
mgmt() { # method path [json] -> body in $TMP/body (private), HTTP code on stdout
  local method=$1 path=$2 data=${3:-}
  local args=(-sS -o "$TMP/body" -w '%{http_code}' -X "$method" --max-time 30
    -H "Authorization: Bearer ${SUPABASE_ACCESS_TOKEN}" -H 'Content-Type: application/json')
  [ -n "$data" ] && args+=(--data "$data")
  : >"$TMP/body" && chmod 600 "$TMP/body"
  curl "${args[@]}" "${API}${path}" || true
}

key_list() { # names and types only, sorted, for the before/after comparison
  local code
  code=$(mgmt GET "/api-keys")
  [ "$code" = 200 ] || return 1
  jq -r '[.[] | "\(.type // "legacy"):\(.name)"] | sort | join(", ")' "$TMP/body"
}

new_key() { # name -> sets NEW_ID and NEW_KEY (masked)
  local name=$1 code
  code=$(mgmt POST "/api-keys?reveal=true" \
    "{\"type\":\"secret\",\"name\":\"${name}\",\"description\":\"F-19 rotation drill, run ${TAG}\",\"secret_jwt_template\":{\"role\":\"service_role\"}}")
  NEW_KEY=$(jq -r '.api_key // empty' "$TMP/body" 2>/dev/null)
  mask "$NEW_KEY"
  NEW_ID=$(jq -r '.id // empty' "$TMP/body" 2>/dev/null)
  case "$code" in 200 | 201) ;; *)
    fail "Could not create key ${name} (HTTP $code: $(jq -r '.message // .error // "no message"' "$TMP/body" 2>/dev/null))." ;;
  esac
  case "$NEW_KEY" in sb_secret_*) ;; *) fail "Key ${name} came back without a secret key value." ;; esac
  [ -n "$NEW_ID" ] || fail "Key ${name} came back without an id."
}

delete_key() { # id name
  local code
  code=$(mgmt DELETE "/api-keys/$1")
  case "$code" in 200 | 204) log "Revoked key \`$2\`." ;; *) fail "Could not revoke key $2 (HTTP $code)." ;; esac
}

# --- Checks ---------------------------------------------------------------------------------------
key_status() { # key -> HTTP code from the REST API
  local key=$1
  if [[ "$key" == sb_* ]]; then
    curl -sS -o /dev/null -w '%{http_code}' --max-time 15 -H "apikey: ${key}" "${URL}/rest/v1/" || true
  else
    curl -sS -o /dev/null -w '%{http_code}' --max-time 15 -H "apikey: ${key}" -H "Authorization: Bearer ${key}" "${URL}/rest/v1/" || true
  fi
}

wait_status() { # key want label max_seconds
  local key=$1 want=$2 label=$3 max=$4 waited=0 got
  while :; do
    got=$(key_status "$key")
    if [ "$got" = "$want" ]; then
      log "${label} gets HTTP ${got} (after ${waited}s)."
      return 0
    fi
    [ "$waited" -ge "$max" ] && { log "${label} still gets HTTP ${got} after ${waited}s (wanted ${want})."; return 1; }
    sleep 10
    waited=$((waited + 10))
  done
}

SUB=$(curl -fsS -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
  "https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/workers/subdomain" | jq -r '.result.subdomain // empty')
[ -n "$SUB" ] || fail "Could not read the workers.dev subdomain."
PAYMENTS="https://wmt-payments-staging.${SUB}.workers.dev/v1/health"
REGISTRATION="https://wmt-registration-staging.${SUB}.workers.dev/v1/health"
NOTIFY="https://wmt-notify-staging.${SUB}.workers.dev/"

payments_ok() {
  curl -fsS --max-time 45 "$PAYMENTS" 2>/dev/null | jq -e '.key_set == true and .service_key == true and .auth_key == true' >/dev/null 2>&1
}
payments_detail() { # the route answers booleans only, so its body is safe to show
  curl -sS -o "$TMP/health" -w 'HTTP %{http_code} in %{time_total}s' --max-time 45 "$PAYMENTS" 2>/dev/null || true
  printf ': %s' "$(jq -c '{key_set, service_key, auth_key}' "$TMP/health" 2>/dev/null || head -c 120 "$TMP/health" | tr -dc '[:alnum:] .,:_-')"
}
health_once() {
  payments_ok || { echo payments; return 1; }
  [ "$(curl -fsS --max-time 15 "$REGISTRATION" 2>/dev/null)" = ok ] || { echo registration; return 1; }
  curl -fsS --max-time 15 "$NOTIFY" 2>/dev/null | jq -e '.ok == true' >/dev/null 2>&1 || { echo notify; return 1; }
}
health_all() { # label
  local attempt failed
  for attempt in 1 2 3 4 5 6; do
    if failed=$(health_once); then
      log "$1: payments (database and Auth accept its key), registration and notify all pass."
      return 0
    fi
    sleep 5
  done
  log "$1: the ${failed} Worker failed its health check."
  [ "$failed" = payments ] && log "Payments health route: $(payments_detail)."
  return 1
}

# --- Workers ----------------------------------------------------------------------------------------
put_key() { # key label
  local w
  for w in "${WORKERS[@]}"; do
    if ! printf '%s' "$1" | "${WRANGLER[@]}" secret put SUPABASE_SERVICE_KEY --config "workers/${w}/wrangler.toml" --env staging >"$TMP/wrangler.log" 2>&1; then
      tail -n 5 "$TMP/wrangler.log"
      log "Could not set the key on the ${w} Worker."
      return 1
    fi
  done
  log "The notify, payments and registration Workers now use $2."
  sleep 30 # let every edge pick up the new version before anything is checked or revoked
}

# --- Drill ------------------------------------------------------------------------------------------
echo "## F-19 staging key-rotation drill (run ${TAG})" >>"$SUMMARY"
log "Project: staging (ref ending …${PROJECT_REF: -4}). Production is refused by the script."

step "0. Starting point"
BEFORE=$(key_list) || fail "Could not list the staging API keys."
log "Keys at the start: ${BEFORE}."
code=$(mgmt GET "/api-keys?reveal=true")
[ "$code" = 200 ] || fail "Could not read the deploy key (HTTP $code)."
DEPLOY_KEY=$(jq -r '([.[] | select(.name == "service_role")] + [.[] | select(.type == "secret")]) | .[0].api_key // empty' "$TMP/body")
DEPLOY_NAME=$(jq -r '([.[] | select(.name == "service_role")] + [.[] | select(.type == "secret")]) | .[0].name // empty' "$TMP/body")
mask "$DEPLOY_KEY"
: >"$TMP/body"
[ -n "$DEPLOY_KEY" ] || fail "No deploy key found."
log "The deploys give the Workers the \`${DEPLOY_NAME}\` key."
health_all "Before the drill" || fail "A Worker was already failing before the drill. Nothing was changed."
done_step

# Background downtime check: the payments Worker's health route every 5 seconds.
(
  while :; do
    if payments_ok; then echo ok; else echo "fail $(date -u +%H:%M:%S)"; fi
    sleep 5
  done
) >"$TMP/monitor" 2>/dev/null &
MONITOR_PID=$!

step "1. Move the Workers onto drill key A"
new_key "drill_a_${TAG}"
A_ID=$NEW_ID A_KEY=$NEW_KEY A_NAME="drill_a_${TAG}"
log "Created key \`${A_NAME}\`."
wait_status "$A_KEY" 200 "Key \`${A_NAME}\`" 120 || { delete_key "$A_ID" "$A_NAME"; fail "The new key never started working. Nothing on the Workers changed."; }
if ! put_key "$A_KEY" "\`${A_NAME}\`" || ! health_all "On key A"; then
  log "Rolling back to the deploy key."
  put_key "$DEPLOY_KEY" "the deploy key again" && health_all "After the rollback"
  delete_key "$A_ID" "$A_NAME"
  fail "A Worker failed on key A. Rolled back to the deploy key before revoking anything."
fi
done_step

step "2. Rotate: move the Workers onto drill key B"
new_key "drill_b_${TAG}"
B_ID=$NEW_ID B_KEY=$NEW_KEY B_NAME="drill_b_${TAG}"
log "Created key \`${B_NAME}\`."
wait_status "$B_KEY" 200 "Key \`${B_NAME}\`" 120 || {
  delete_key "$B_ID" "$B_NAME"
  put_key "$DEPLOY_KEY" "the deploy key again"; health_all "After the rollback"; delete_key "$A_ID" "$A_NAME"
  fail "Key B never started working. Rolled back to the deploy key."
}
if ! put_key "$B_KEY" "\`${B_NAME}\`" || ! health_all "On key B"; then
  log "Rolling back to key A."
  put_key "$A_KEY" "\`${A_NAME}\` again" && health_all "After the rollback"
  delete_key "$B_ID" "$B_NAME"
  put_key "$DEPLOY_KEY" "the deploy key again"; health_all "Back on the deploy key"; delete_key "$A_ID" "$A_NAME"
  fail "A Worker failed on key B. Rolled back to key A before revoking it, then to the deploy key."
fi
done_step

step "3. Revoke the old key A"
delete_key "$A_ID" "$A_NAME"
A_REFUSED=yes
wait_status "$A_KEY" 401 "The revoked key \`${A_NAME}\`" 600 || A_REFUSED=no
wait_status "$B_KEY" 200 "The new key \`${B_NAME}\`" 30 || B_WORKS=no
health_all "After revoking A (the Workers are on B)" || B_HEALTH=no
done_step

step "4. Put staging back the way the deploys expect"
put_key "$DEPLOY_KEY" "the deploy key (\`${DEPLOY_NAME}\`) again" || fail "Could not put the deploy key back. The Workers are still on \`${B_NAME}\`, which is still live."
health_all "Back on the deploy key" || fail "A Worker failed on the deploy key. Key \`${B_NAME}\` is still live and was not revoked."
delete_key "$B_ID" "$B_NAME"
B_REFUSED=yes
wait_status "$B_KEY" 401 "The revoked key \`${B_NAME}\`" 600 || B_REFUSED=no
health_all "At the end" || END_HEALTH=no
AFTER=$(key_list) || AFTER="(could not list)"
log "Keys at the end: ${AFTER}."
done_step

kill "$MONITOR_PID" 2>/dev/null; MONITOR_PID=""
CHECKS=$(grep -c . "$TMP/monitor" || true)
FAILS=$(grep -c '^fail' "$TMP/monitor" || true)
log "Downtime check: ${CHECKS} calls to the payments Worker's health route, ${FAILS} failed."
[ "$FAILS" = 0 ] || grep '^fail' "$TMP/monitor" | head -n 10 | sed 's/^/  /'

PROBLEMS=()
[ "${A_REFUSED}" = yes ] || PROBLEMS+=("the revoked key A was not refused with 401")
[ "${B_WORKS:-yes}" = yes ] || PROBLEMS+=("key B did not work after A was revoked")
[ "${B_HEALTH:-yes}" = yes ] || PROBLEMS+=("a Worker failed after A was revoked")
[ "${B_REFUSED}" = yes ] || PROBLEMS+=("the revoked key B was not refused with 401")
[ "${END_HEALTH:-yes}" = yes ] || PROBLEMS+=("a Worker failed at the end")
[ "$FAILS" = 0 ] || PROBLEMS+=("${FAILS} health calls failed during the drill")
[ "$BEFORE" = "$AFTER" ] || PROBLEMS+=("the key list differs from the start")
if [ "${#PROBLEMS[@]}" -gt 0 ]; then
  fail "$(IFS=';'; echo "${PROBLEMS[*]}")"
fi
log "**Drill passed.**"
