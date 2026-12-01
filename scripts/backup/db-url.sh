#!/usr/bin/env bash
# Prints a postgres:// URL for a project's session pooler (IPv4; GitHub runners have no IPv6).
# Needs SUPABASE_ACCESS_TOKEN, PROJECT_REF, SUPABASE_DB_PASSWORD. The password is masked in logs.
set -euo pipefail
pooler=$(curl -fsS -H "Authorization: Bearer ${SUPABASE_ACCESS_TOKEN:?}" \
  "https://api.supabase.com/v1/projects/${PROJECT_REF:?}/config/database/pooler" \
  | jq -r '[.[] | select(.pool_mode == "session")][0] // .[0] | "\(.db_host):\(.db_port // 5432)/\(.db_name)|\(.db_user)"')
[ -n "${GITHUB_ACTIONS:-}" ] && echo "::add-mask::${SUPABASE_DB_PASSWORD:?}"
password=$(jq -rn --arg p "${SUPABASE_DB_PASSWORD:?}" '$p|@uri')
echo "postgresql://${pooler##*|}:${password}@${pooler%%|*}?sslmode=require"
