#!/usr/bin/env bash
# OLD-COPY: prove the copy that copy.sh uploaded can be read back whole.
#
#   scripts/old-copy/proof.sh <work-dir>
#
# Downloads the encrypted copy again, decrypts it with the backups' private key, checks the plain tar against the manifest's
# checksum, restores the database into a throwaway database, and compares:
#   - every table's row count with the count read from the source when the copy was made;
#   - each bucket's number of files and total bytes with the source's listing.
# Prints counts, sizes and table or bucket names only. Exits 1 on any difference.
#
# Needs DEST_S3_ENDPOINT, DEST_BUCKET, DEST_S3_KEY_ID, DEST_S3_SECRET, COPY_KEY, AGE_IDENTITY (the private key, as text) and
# RESTORE_DB_URL (a throwaway database a superuser can write to, e.g. a local Supabase stack's supabase_admin).
set -euo pipefail
umask 077
work="${1:?usage: proof.sh <work-dir>}"
here="$(cd "$(dirname "$0")" && pwd)"
: "${DEST_S3_ENDPOINT:?}" "${DEST_BUCKET:?}" "${DEST_S3_KEY_ID:?}" "${DEST_S3_SECRET:?}" "${COPY_KEY:?}" "${AGE_IDENTITY:?}" "${RESTORE_DB_URL:?}"
dest_s3() { AWS_ACCESS_KEY_ID="$DEST_S3_KEY_ID" AWS_SECRET_ACCESS_KEY="$DEST_S3_SECRET" AWS_DEFAULT_REGION="${DEST_S3_REGION:-auto}" \
  aws --endpoint-url "$DEST_S3_ENDPOINT" --no-cli-pager "$@"; }
p="$work/proof"
rm -rf "$p"; mkdir -p "$p/copy"
bad=0

# 1. Back from the store, decrypted, byte for byte.
dest_s3 s3 cp "s3://$DEST_BUCKET/$COPY_KEY/old-app-copy.tar.age" "$p/copy.tar.age" --only-show-errors
dest_s3 s3 cp "s3://$DEST_BUCKET/$COPY_KEY/manifest.txt" "$p/manifest.txt" --only-show-errors
printf '%s\n' "$AGE_IDENTITY" > "$p/identity"
age -d -i "$p/identity" -o "$p/copy.tar" "$p/copy.tar.age"
rm -f "$p/identity"
want=$(sed -n 's/^tar_sha256=//p' "$p/manifest.txt")
got=$(sha256sum "$p/copy.tar" | cut -d' ' -f1)
if [ "$want" = "$got" ]; then echo "Decrypted copy: checksum matches the manifest"; else echo "::error::Decrypted copy: checksum differs"; bad=1; fi
tar -C "$p/copy" -xf "$p/copy.tar"

# 2. The files: each bucket's count and bytes against the source's listing.
while IFS=, read -r bucket n bytes; do
  d="$p/copy/files/$bucket"
  hn=$( [ -d "$d" ] && find "$d" -type f | wc -l || echo 0)
  hb=$( [ -d "$d" ] && find "$d" -type f -printf '%s\n' | awk '{s+=$1} END {print s+0}' || echo 0)
  if [ "$hn" -eq "$n" ] && [ "$hb" -eq "$bytes" ]; then echo "Bucket $bucket: $n files, $bytes bytes, the same"
  else echo "::error::Bucket $bucket: source $n files, $bytes bytes; copy $hn files, $hb bytes"; bad=1; fi
done < "$p/copy/source-files.csv"

# 3. The database, restored into the throwaway one. pg_restore's own messages can quote a row, so only their number and the
#    tables whose data failed are shown.
set +e
pg_restore --clean --if-exists --no-owner --no-acl --dbname "$RESTORE_DB_URL" "$p/copy/db.dump" 2> "$p/restore.log"
set -e
echo "pg_restore messages: $(grep -c '^pg_restore: error' "$p/restore.log" || true) (their text stays on the runner)"
grep -o 'COPY failed for table "[^"]*"' "$p/restore.log" | sort -u | sed 's/^/::warning::/' || true
# PROOF_BREAK=1 (practice only): take one row out of the restored copy, to show the comparison catches it.
if [ -n "${PROOF_BREAK:-}" ]; then
  psql "$RESTORE_DB_URL" -XAtq -v ON_ERROR_STOP=1 -c "set session_replication_role = replica; delete from public.made_up_posts where ctid = (select ctid from public.made_up_posts limit 1)"
fi
psql "$RESTORE_DB_URL" -XAtq -v ON_ERROR_STOP=1 -F ',' -f "$here/counts.sql" > "$p/restored-counts.csv"
python3 - "$p/copy/source-counts.csv" "$p/restored-counts.csv" <<'PY' || bad=1
import csv, sys
src = {r[0]: int(r[1]) for r in csv.reader(open(sys.argv[1])) if r}
got = {r[0]: int(r[1]) for r in csv.reader(open(sys.argv[2])) if r}
diff = [(t, n, got.get(t)) for t, n in sorted(src.items()) if got.get(t) != n]
print(f"Tables: {len(src)} at the source, {len(src) - len(diff)} with the same row count in the restored copy")
for t, n, g in diff:
    print(f"::error::{t}: source {n} rows, restored {'missing' if g is None else g}")
sys.exit(1 if diff else 0)
PY
rm -rf "$p"
[ "$bad" -eq 0 ] && echo "PROOF: the copy is whole." || { echo "::error::PROOF: differences above."; exit 1; }
