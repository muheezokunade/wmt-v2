#!/usr/bin/env bash
# SALAH-QUEUE (Reviewer, #830 27 Dec 01:12): the notify Worker's config for a deploy. Makes the salah runs queue if it
# isn't there yet, and prints the config to deploy with: wrangler.toml as it is, or, if the queue can't be made (the
# Cloudflare key may lack the account permission for Queues, Edit), a copy without the queue's block, so the Worker
# runs exactly as before with its extra runs. Never fails the deploy for the queue.
#   Usage: scripts/workers/notify-config.sh <staging|production> <wrangler version>
set -uo pipefail
env=$1
version=$2
case "$env" in
  staging) queue=wmt-salah-runs-staging ;;
  production) queue=wmt-salah-runs ;;
  *) echo "::error::notify-config: staging or production" >&2; exit 2 ;;
esac
config=workers/notify/wrangler.toml
if npx --yes "wrangler@${version}" queues info "$queue" >/dev/null 2>&1 \
   || npx --yes "wrangler@${version}" queues create "$queue" >/dev/null 2>"${RUNNER_TEMP:-/tmp}/queue-create.err"; then
  echo "Salah runs queue: $queue" >&2
  echo "$config"
  exit 0
fi
# Only the first line of the error, which names the problem, never a key.
reason=$(head -c 300 "${RUNNER_TEMP:-/tmp}/queue-create.err" | tr -d '\r' | head -n 1)
echo "::warning::The salah runs queue $queue couldn't be made (${reason:-no reason given}). The notify Worker is deployed without it and runs as before. If it's the key, it needs the account permission for Queues (Edit)." >&2
out=workers/notify/wrangler.noqueue.toml
sed '/^# SALAH-QUEUE start/,/^# SALAH-QUEUE end/d' "$config" > "$out"
echo "$out"
