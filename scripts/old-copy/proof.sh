#!/usr/bin/env bash
# OLD-COPY: prove the copy that copy.sh uploaded can be read back whole.
#
#   scripts/old-copy/proof.sh <work-dir>
#
# Downloads the encrypted copy again, decrypts it with the backups' private key, checks the plain tar against the manifest's
# checksum, and then:
#   - counts every table's rows in the dump itself and compares them with the source's counts (this decides: it doesn't
#     depend on the throwaway database's Supabase version);
#   - restores the dump into a throwaway database and compares again (compare.py says which differences are explained);
#   - compares each bucket's number of files and total bytes with the source's listing.
# The log shows counts only (names too in practice); see lib.sh. Exits 1 on any loss.
#
# Needs DEST_S3_ENDPOINT, DEST_BUCKET, DEST_S3_KEY_ID, DEST_S3_SECRET, COPY_KEY, AGE_IDENTITY (the private key, as text) and
# RESTORE_DB_URL (a throwaway database a superuser can write to, e.g. a local Supabase stack's supabase_admin).
set -euo pipefail
umask 077
work="${1:?usage: proof.sh <work-dir>}"
here="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=scripts/old-copy/lib.sh
. "$here/lib.sh"
: "${DEST_S3_ENDPOINT:?}" "${DEST_BUCKET:?}" "${DEST_S3_KEY_ID:?}" "${DEST_S3_SECRET:?}" "${COPY_KEY:?}" "${AGE_IDENTITY:?}" "${RESTORE_DB_URL:?}"
p="$work/proof"
rm -rf "$p"
mkdir -p "$p/copy"
held_dir "$p"
trap 'release_held; rm -rf "$p/copy" "$p/copy.tar" "$p/copy.tar.age"' EXIT
bad=0

# 1. Back from the store, decrypted, byte for byte.
run download dest_s3 s3 cp "s3://$DEST_BUCKET/$COPY_KEY/old-app-copy.tar.age" "$p/copy.tar.age" --only-show-errors
run download dest_s3 s3 cp "s3://$DEST_BUCKET/$COPY_KEY/manifest.txt" "$p/manifest.txt" --only-show-errors
printf '%s\n' "$AGE_IDENTITY" > "$p/identity"
run decrypt age -d -i "$p/identity" -o "$p/copy.tar" "$p/copy.tar.age"
rm -f "$p/identity"
want=$(sed -n 's/^tar_sha256=//p' "$p/manifest.txt")
got=$(sha256sum "$p/copy.tar" | cut -d' ' -f1)
if [ "$want" = "$got" ]; then echo "Decrypted copy: checksum matches the manifest"; else echo "::error::Decrypted copy: checksum differs"; bad=1; fi
run untar tar -C "$p/copy" -xf "$p/copy.tar"

# 2. The files: each bucket's count and bytes against the source's listing.
i=0
while IFS=, read -r bucket n bytes; do
  i=$((i + 1))
  d="$p/copy/files/$bucket"
  hn=0; hb=0
  if [ -d "$d" ]; then
    hn=$(find "$d" -type f | wc -l)
    hb=$(find "$d" -type f -printf '%s\n' | awk '{s+=$1} END {print s+0}')
  fi
  label=$(name bucket "$i" "$bucket")
  if [ "$hn" -eq "$n" ] && [ "$hb" -eq "$bytes" ]; then echo "Bucket $label: $n files, $bytes bytes, the same"
  else echo "::error::Bucket $label: source $n files, $bytes bytes; copy $hn files, $hb bytes"; bad=1; fi
done < "$p/copy/source-files.csv"

# 3. The rows in the dump itself.
run read-dump pg_restore --data-only --file - "$p/copy/db.dump" | python3 "$here/dump-counts.py" > "$p/dump-counts.csv"

# 4. The restore into the throwaway database. pg_restore's messages can quote a row: held back, except which tables'
#    data it couldn't load (their bare names, kept in a file, never printed).
set +e
pg_restore --clean --if-exists --no-owner --no-acl --dbname "$RESTORE_DB_URL" "$p/copy/db.dump" 2> "$HELD/restore.log"
set -e
echo "pg_restore: $(grep -c '^pg_restore: error' "$HELD/restore.log" || true) message(s), held back"
{ grep -o 'COPY failed for table "[^"]*"' "$HELD/restore.log" || true; } | sed 's/^COPY failed for table "//; s/"$//' | sort -u > "$p/copy-failed.txt"
# PROOF_BREAK=1 (practice only): take one row out of the restored copy, to show the comparison catches it.
if [ -n "${PROOF_BREAK:-}" ]; then
  run break psql "$RESTORE_DB_URL" -XAtq -v ON_ERROR_STOP=1 \
    -c "set session_replication_role = replica; delete from public.made_up_posts where ctid = (select ctid from public.made_up_posts limit 1)"
fi
run restored-counts psql "$RESTORE_DB_URL" -XAtq -v ON_ERROR_STOP=1 -F ',' -f "$here/counts.sql" > "$p/restored-counts.csv"
python3 "$here/compare.py" "$p/copy/source-counts.csv" "$p/dump-counts.csv" "$p/restored-counts.csv" "$p/copy-failed.txt" "$HELD/names.log" || bad=1

if [ "$bad" -eq 0 ]; then echo "PROOF: the copy is whole."; else echo "::error::PROOF: differences above."; exit 1; fi
