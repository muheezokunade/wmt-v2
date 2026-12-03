#!/usr/bin/env bash
# G-10: delete accounts whose members asked for it (You > Settings > Delete my account).
# For each: delete their files from R2 (a missing object counts as gone), remove those rows, then
# delete the account; everything else that was theirs goes with it (foreign keys cascade), except
# payment records, which stay without the person (DEC-32). Then payment records older than 6 years
# are deleted.
#
#   scripts/accounts/delete.sh                       list only (dry run)
#   ACCOUNT_DELETION=true scripts/accounts/delete.sh  delete
#
# Needs DB_URL (database owner), R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY.
set -euo pipefail
: "${DB_URL:?}" "${R2_ACCOUNT_ID:?}" "${R2_BUCKET:?}" "${R2_ACCESS_KEY_ID:?}" "${R2_SECRET_ACCESS_KEY:?}"
base="https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${R2_BUCKET}"
sql() { psql "$DB_URL" -At -v ON_ERROR_STOP=1 -c "$1"; }

# Payment records older than 6 years (DEC-32): counted on a dry run, deleted otherwise.
if [ "${ACCOUNT_DELETION:-false}" = "true" ]; then expire=true; else expire=false; fi
echo "Payment records older than 6 years: $(sql "select private.expire_payment_records(${expire})")"

accounts=$(sql "select user_id from private.accounts_due_for_deletion(50)")
count=$(printf '%s' "$accounts" | grep -c . || true)
echo "Accounts waiting to be deleted: ${count}"
if [ "${ACCOUNT_DELETION:-false}" != "true" ]; then
  [ "$count" -gt 0 ] && printf '%s\n' "$accounts" | sed 's/^/  /'
  echo "Dry run: nothing deleted. Set ACCOUNT_DELETION=true to delete."
  exit 0
fi

failed=0
for user in $accounts; do
  files=$(sql "select id || ' ' || r2_key from private.account_files('${user}')")
  ok=1
  while read -r id key; do
    [ -n "${id:-}" ] || continue
    status=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE \
      --aws-sigv4 "aws:amz:auto:s3" --user "${R2_ACCESS_KEY_ID}:${R2_SECRET_ACCESS_KEY}" "$base/$key")
    if [ "$status" = "204" ] || [ "$status" = "200" ] || [ "$status" = "404" ]; then
      sql "select private.forget_file('${id}')" >/dev/null
    else
      echo "::warning::Could not delete a file of account ${user} (HTTP ${status}); the account waits for the next run."
      ok=0
    fi
  done <<< "$files"
  if [ "$ok" = "1" ]; then
    deleted=$(sql "select private.delete_account('${user}')")
    echo "Account ${user}: deleted=${deleted}"
  else
    failed=$((failed + 1))
  fi
done
[ "$failed" -eq 0 ]
