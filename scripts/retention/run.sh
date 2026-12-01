#!/usr/bin/env bash
# F-14: delete files past their retention date, from R2 and then from public.files.
#
#   scripts/retention/run.sh            list only (dry run): what would be deleted
#   RETENTION_DELETE=true scripts/retention/run.sh   delete
#
# Needs: DB_URL (the project's Postgres, as the database owner), R2_ACCOUNT_ID, R2_BUCKET,
# R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY (that environment's bucket-scoped keys).
# Order per file: delete the R2 object first (a missing object counts as gone), then the row,
# so a row never points at nothing for long and an object is never left without its row.
set -euo pipefail
: "${DB_URL:?}" "${R2_ACCOUNT_ID:?}" "${R2_BUCKET:?}" "${R2_ACCESS_KEY_ID:?}" "${R2_SECRET_ACCESS_KEY:?}"
LIMIT="${RETENTION_LIMIT:-500}"
base="https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${R2_BUCKET}"

due=$(psql "$DB_URL" -At -F $'\t' -v ON_ERROR_STOP=1 \
  -c "select id, r2_key, kind, retention_until from private.files_due_for_deletion(${LIMIT})")
count=$(printf '%s' "$due" | grep -c . || true)
echo "Files past their retention date: ${count}"
printf '%s\n' "$due" | awk -F'\t' 'NF { print "  " $3 "  " $1 "  due " $4 }'

if [ "${RETENTION_DELETE:-false}" != "true" ]; then
  echo "Dry run: nothing deleted. Set RETENTION_DELETE=true to delete."
  exit 0
fi
[ "$count" -gt 0 ] || exit 0

gone=()
failed=0
while IFS=$'\t' read -r id key _kind _due; do
  [ -n "$id" ] || continue
  status=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE \
    --aws-sigv4 "aws:amz:auto:s3" --user "${R2_ACCESS_KEY_ID}:${R2_SECRET_ACCESS_KEY}" "$base/$key")
  if [ "$status" = "204" ] || [ "$status" = "200" ] || [ "$status" = "404" ]; then
    gone+=("$id")
  else
    echo "::warning::Could not delete $key from R2 (HTTP $status); its row is kept for the next run."
    failed=$((failed + 1))
  fi
done <<< "$due"

if [ "${#gone[@]}" -gt 0 ]; then
  ids=$(IFS=,; echo "${gone[*]}")
  deleted=$(psql "$DB_URL" -At -v ON_ERROR_STOP=1 -c "select count(*) from private.delete_expired_files('{${ids}}'::uuid[])")
  echo "Deleted ${deleted} file(s) from R2 and the files table."
fi
[ "$failed" -eq 0 ]
