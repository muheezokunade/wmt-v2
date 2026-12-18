#!/usr/bin/env bash
# Synthetic queue only. Do not read or write a Supabase database here.
set -euo pipefail
cd "$(dirname "$0")"
node queue.mjs
# Let the last nested traces reach the numeric-only tail before closing it.
sleep 10
