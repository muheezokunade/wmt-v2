#!/usr/bin/env bash
# OLD-COPY (Reviewer, #830 25 Dec): a full private copy of the OLD app (muheezokunade/wmt's Supabase project), kept apart
# from the nightly backups, so the old project can be moved to a Free organisation (or closed) without losing anything.
#
#   scripts/old-copy/copy.sh <work-dir>
#
# 1. The whole database: pg_dump (custom format) through a temporary read-only login made for this, and every table's row
#    count read from the source in the same run.
# 2. Every stored file: each Storage bucket through Supabase Storage's S3 endpoint, with a temporary S3 access key, and the
#    number and total size of the objects as Storage lists them.
# 3. One tar of both, encrypted with age to the backups' public key BEFORE anything leaves this machine, uploaded to its own
#    bucket (no lifecycle rule), with a manifest of counts beside it.
# 4. The proof (proof.sh): the encrypted copy is downloaded again, decrypted, checked byte for byte, and restored into a
#    throwaway database; row counts per table and the files' count and size are compared with the source.
#
# Logs show counts, sizes and table names only: never a row, a file name or a path inside a bucket.
#
# Needs (all from the environment; none is ever printed):
#   SRC_DB_URL                      postgres://wmt_copy:...@<old project pooler>/postgres (temporary login, see the runbook)
#   SRC_S3_ENDPOINT, SRC_S3_REGION  https://<old ref>.supabase.co/storage/v1/s3 and the project's region
#   SRC_S3_KEY_ID, SRC_S3_SECRET    a Storage S3 access key made for this and revoked after
#   DEST_S3_ENDPOINT, DEST_BUCKET   R2: https://<account>.r2.cloudflarestorage.com and the copy's own bucket
#   DEST_S3_KEY_ID, DEST_S3_SECRET  an R2 token for that bucket only
#   AGE_RECIPIENT                   the age public key (vars.BACKUP_AGE_RECIPIENT)
#   COPY_KEY                        where it goes in the bucket, e.g. old-app/2026-12-27T15-00Z
set -euo pipefail
umask 077
work="${1:?usage: copy.sh <work-dir>}"
here="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$work/copy/files"
: "${SRC_DB_URL:?}" "${SRC_S3_ENDPOINT:?}" "${SRC_S3_KEY_ID:?}" "${SRC_S3_SECRET:?}" "${DEST_S3_ENDPOINT:?}" "${DEST_BUCKET:?}"
: "${DEST_S3_KEY_ID:?}" "${DEST_S3_SECRET:?}" "${AGE_RECIPIENT:?}" "${COPY_KEY:?}"

src_s3() { AWS_ACCESS_KEY_ID="$SRC_S3_KEY_ID" AWS_SECRET_ACCESS_KEY="$SRC_S3_SECRET" AWS_DEFAULT_REGION="${SRC_S3_REGION:-us-east-1}" \
  aws --endpoint-url "$SRC_S3_ENDPOINT" --no-cli-pager "$@"; }
dest_s3() { AWS_ACCESS_KEY_ID="$DEST_S3_KEY_ID" AWS_SECRET_ACCESS_KEY="$DEST_S3_SECRET" AWS_DEFAULT_REGION="${DEST_S3_REGION:-auto}" \
  aws --endpoint-url "$DEST_S3_ENDPOINT" --no-cli-pager "$@"; }

# 1. The database, and its row counts at the same moment (one repeatable-read snapshot for the counts).
psql "$SRC_DB_URL" -XAtq -c "select current_setting('server_version_num')" > "$work/copy/server-version.txt"
echo "Source Postgres: $(cut -c1-2 "$work/copy/server-version.txt")"
pg_dump "$SRC_DB_URL" --format=custom --compress=6 --file "$work/copy/db.dump"
psql "$SRC_DB_URL" -XAtq -v ON_ERROR_STOP=1 -F ',' -f "$here/counts.sql" > "$work/copy/source-counts.csv"
echo "Database: $(wc -l < "$work/copy/source-counts.csv") tables, $(awk -F, '{s+=$2} END {print s+0}' "$work/copy/source-counts.csv") rows, dump $(wc -c < "$work/copy/db.dump") bytes"

# 2. The files, bucket by bucket. The listing's own count and size are the source's numbers.
src_s3 s3api list-buckets --query 'Buckets[].Name' --output text | tr '\t' '\n' | sed '/^$/d;/^None$/d' > "$work/copy/buckets.txt"
# SKIP_BUCKETS (practice only, where the copy's store is the same local server): buckets that aren't the old app's.
for b in ${SKIP_BUCKETS:-}; do sed -i "/^${b}\$/d" "$work/copy/buckets.txt"; done
: > "$work/copy/source-files.csv"
while read -r bucket; do
  # Sizes only, every page (the CLI pages by itself); an empty bucket lists "None".
  src_s3 s3api list-objects-v2 --bucket "$bucket" --query 'Contents[].Size' --output text \
    | tr '\t' '\n' | { grep -E '^[0-9]+$' || true; } | awk -v b="$bucket" '{n++; s+=$1} END {print b","n+0","s+0}' >> "$work/copy/source-files.csv"
  src_s3 s3 sync "s3://$bucket" "$work/copy/files/$bucket" --only-show-errors
done < "$work/copy/buckets.txt"
echo "Files: $(wc -l < "$work/copy/buckets.txt") buckets, $(awk -F, '{n+=$2; s+=$3} END {print n+0" objects, "s+0" bytes"}' "$work/copy/source-files.csv") at the source;" \
  "$(find "$work/copy/files" -type f | wc -l) files, $(find "$work/copy/files" -type f -printf '%s\n' | awk '{s+=$1} END {print s+0}') bytes downloaded"

# 3. One tar, encrypted here, then uploaded. The plain tar's checksum goes in the manifest for the proof.
tar -C "$work/copy" -cf "$work/old-app-copy.tar" .
sha256sum "$work/old-app-copy.tar" | cut -d' ' -f1 > "$work/tar.sha256"
age -r "$AGE_RECIPIENT" -o "$work/old-app-copy.tar.age" "$work/old-app-copy.tar"
rm -f "$work/old-app-copy.tar"
{
  echo "created_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "git_sha=${GITHUB_SHA:-local}"
  echo "tar_sha256=$(cat "$work/tar.sha256")"
  echo "encrypted_bytes=$(wc -c < "$work/old-app-copy.tar.age")"
  echo "tables=$(wc -l < "$work/copy/source-counts.csv")"
  echo "rows=$(awk -F, '{s+=$2} END {print s+0}' "$work/copy/source-counts.csv")"
  echo "buckets=$(wc -l < "$work/copy/buckets.txt")"
  echo "objects=$(awk -F, '{n+=$2} END {print n+0}' "$work/copy/source-files.csv")"
  echo "object_bytes=$(awk -F, '{s+=$3} END {print s+0}' "$work/copy/source-files.csv")"
} > "$work/manifest.txt"
dest_s3 s3 cp "$work/old-app-copy.tar.age" "s3://$DEST_BUCKET/$COPY_KEY/old-app-copy.tar.age" --only-show-errors
dest_s3 s3 cp "$work/manifest.txt" "s3://$DEST_BUCKET/$COPY_KEY/manifest.txt" --only-show-errors
echo "Uploaded $COPY_KEY ($(wc -c < "$work/old-app-copy.tar.age") bytes, encrypted)"
# Nothing readable stays on the runner past this point except what the proof needs, and the runner is thrown away.
