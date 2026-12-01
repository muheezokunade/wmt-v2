#!/usr/bin/env bash
# A postgres:// URL for a project's session pooler (IPv4; GitHub runners have no IPv6).
# Needs SUPABASE_ACCESS_TOKEN, PROJECT_REF, SUPABASE_DB_PASSWORD.
# In GitHub Actions it masks the password (plain and URL-encoded) and writes DB_URL to
# $GITHUB_ENV itself, so the URL never passes through a captured command output. Elsewhere
# it prints the URL.
set -euo pipefail
pooler=$(curl -fsS -H "Authorization: Bearer ${SUPABASE_ACCESS_TOKEN:?}" \
  "https://api.supabase.com/v1/projects/${PROJECT_REF:?}/config/database/pooler" \
  | jq -r '[.[] | select(.pool_mode == "session")][0] // .[0] | "\(.db_host):\(.db_port // 5432)/\(.db_name)|\(.db_user)"')
password=$(jq -rn --arg p "${SUPABASE_DB_PASSWORD:?}" '$p|@uri')
url="postgresql://${pooler##*|}:${password}@${pooler%%|*}?sslmode=require"
if [ -n "${GITHUB_ENV:-}" ]; then
  echo "::add-mask::${SUPABASE_DB_PASSWORD}"
  echo "::add-mask::${password}"
  echo "DB_URL=${url}" >> "$GITHUB_ENV"
  echo "DB_URL set (session pooler ${pooler%%/*})."
else
  echo "$url"
fi
