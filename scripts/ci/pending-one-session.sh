#!/usr/bin/env bash
# ONE-SESSION (#27, Reviewer 23 Dec): apply a pull request's new migrations the way a release does.
#
# A release runs `supabase db push`, which applies every pending migration in ONE database session. So a temporary
# helper one migration leaves behind (pg_temp.patch on 22 Dec) stops the next one with "already exists". Running
# each file in its own session hides that.
#
# This starts a local database at the base's level (the PR's new files set aside), then applies the new files
# together with `supabase migration up --local`, which uses one session as `db push` does.
#
# Usage: pending-one-session.sh BASE_SHA        (run from the repository root, after `supabase` is installed)
# SUPABASE may name another binary; the test uses a stub.
set -euo pipefail
base=${1:?base commit}
supabase=${SUPABASE:-supabase}
dir=supabase/migrations

# Only files the PR adds. A changed or renamed migration that is already applied would not run again on release, so
# it is not "pending"; other checks look after those.
mapfile -t added < <(git diff --diff-filter=A --name-only "$base"...HEAD -- "$dir/*.sql" | sort)
if [ "${#added[@]}" -eq 0 ]; then
  echo "No new migrations in this pull request, so there is nothing pending to apply."
  exit 0
fi

# A release only applies new files that sort after the newest one already applied. One that sorts earlier would be
# refused there, so say so here, plainly, instead of letting it pass.
newest_base=$(git ls-tree --name-only "$base" "$dir/" | grep '\.sql$' | sort | tail -n 1 || true)
for f in "${added[@]}"; do
  if [ -n "$newest_base" ] && [[ "$(basename "$f")" < "$(basename "$newest_base")" ]]; then
    echo "not ok - $(basename "$f") sorts before $(basename "$newest_base"), the newest migration on the base. A release would refuse it; give it a later number." >&2
    exit 1
  fi
done

echo "New migrations, applied together in one session after the base's:"
printf '  %s\n' "${added[@]}"

aside=$(mktemp -d)
restore() { for f in "${added[@]}"; do [ -f "$aside/$(basename "$f")" ] && mv "$aside/$(basename "$f")" "$f"; done; rmdir "$aside" 2>/dev/null || true; }
trap restore EXIT
for f in "${added[@]}"; do mv "$f" "$aside/"; done

"$supabase" db start
restore
trap - EXIT

"$supabase" migration up --local
"$supabase" migration list --local
echo "ok - the base's migrations, then this pull request's ${#added[@]} in one session"
