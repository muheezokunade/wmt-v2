#!/usr/bin/env bash
# F-09: the backups bucket through R2's S3 API (curl's built-in SigV4 signing).
# Needs R2_ACCOUNT_ID, R2_BACKUPS_ACCESS_KEY_ID, R2_BACKUPS_SECRET_ACCESS_KEY. Bucket: wmt-v2-backups.
#
#   scripts/backup/r2.sh put <local-file> <key>
#   scripts/backup/r2.sh get <key> <local-file>
#   scripts/backup/r2.sh latest <prefix>        prints the newest key under <prefix>
#
# There is no delete: old backups are removed by the bucket's 30-day lifecycle rule.
set -euo pipefail
BUCKET="${R2_BACKUPS_BUCKET:-wmt-v2-backups}"
base="https://${R2_ACCOUNT_ID:?}.r2.cloudflarestorage.com/${BUCKET}"
sign=(--aws-sigv4 "aws:amz:auto:s3" --user "${R2_BACKUPS_ACCESS_KEY_ID:?}:${R2_BACKUPS_SECRET_ACCESS_KEY:?}")

case "${1:-}" in
  put)
    curl -fsS "${sign[@]}" -X PUT -H "Content-Type: application/octet-stream" --upload-file "$2" "$base/$3" -o /dev/null
    echo "Uploaded $3 ($(wc -c < "$2" | tr -d ' ') bytes)"
    ;;
  get)
    curl -fsS "${sign[@]}" "$base/$2" -o "$3"
    ;;
  latest)
    # Keys are named by UTC time, so the last one listed is the newest.
    curl -fsS "${sign[@]}" "$base?list-type=2&prefix=$2" \
      | grep -o '<Key>[^<]*</Key>' | sed 's/<[^>]*>//g' | sort | tail -1
    ;;
  *)
    echo "usage: r2.sh put|get|latest" >&2
    exit 2
    ;;
esac
