#!/usr/bin/env bash
# The three local servers the state checks use. Usage: scripts/looks/states/serve.sh ../wmt-main
# (a main checkout with its own node_modules). Stop them with Ctrl-C, or kill this script.
set -euo pipefail
main=$(cd "${1:?the path of a local main checkout}" && pwd)
node scripts/looks/prepare-baseline.mjs "$main"
line="  { path: '/dev/looks-states/*', lazy: () => import('../routes/dev/LooksStatesPreview') },"
# The /dev routes are in devRoutes.tsx since DEV-PROD (#540), and were in routes.tsx before it.
routes="$main/src/app/devRoutes.tsx"; [ -f "$routes" ] || routes="$main/src/app/routes.tsx"
grep -qF "$line" "$routes" || sed -i "\|path: '/dev/looks/\*'|a\\$line" "$routes"
# Addresses nothing listens on: the checks answer them inside the browser (harness.mjs).
if [ -z "${VITE_SUPABASE_URL:-}" ]; then
  export VITE_SUPABASE_URL=http://127.0.0.1:5199 VITE_SUPABASE_ANON_KEY=local-stub VITE_FILES_URL=http://127.0.0.1:5198 VITE_QURAN_READER_URL=http://127.0.0.1:5197
fi
# Refund buttons show only with a Paystack test key (#695). A made-up one, the same for all three; nothing is ever sent.
export VITE_PAYSTACK_PUBLIC_KEY=pk_test_looks_made_up
trap 'kill $(jobs -p) 2>/dev/null || true' EXIT
(cd "$main" && exec node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5174 --strictPort) &
# Both run in this checkout, and since Vite 8 a second server in one folder stops itself unless it's told to carry on.
VITE_LOOKS=true node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5173 --strictPort --bypass-lock &
VITE_LOOKS=false node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5175 --strictPort --bypass-lock &
wait
