#!/usr/bin/env bash
# OLD-COPY: a throwaway Supabase database on this runner to restore the copy into (Supabase's roles and extensions are
# there, as on the old project). Its address: postgresql://supabase_admin:postgres@127.0.0.1:54322/postgres
set -euo pipefail
scratch="$(mktemp -d)"
cd "$scratch"
supabase init --force >/dev/null
sed -i.bak 's/^major_version = .*/major_version = 17/' supabase/config.toml
supabase db start >/dev/null 2>&1 || { echo "::error::The throwaway database didn't start"; exit 1; }
echo "Throwaway database ready."
