#!/usr/bin/env bash
# LOAD-STAGING: the dry run on a THROWAWAY local database (CI on a pull request, or a builder's machine). Counts every table's
# rows, seeds, sends the traffic, closes the made-up Space only, tears down, counts again, and fails if anything other than the close's job
# receipts (private.job_runs) is different from before.
#   bash scripts/load/staging/rehearse.sh postgresql://postgres:postgres@127.0.0.1:54322/postgres
set -euo pipefail
cd "$(dirname "$0")"
db=${1:?a local database address}
case "$db" in *@127.0.0.1:*|*@localhost:*) ;; *) echo "A local database only." >&2; exit 1 ;; esac
counts() {
  psql "$db" -X -qAt -c "select string_agg(format('%s.%s=%s', n.nspname, c.relname,
    (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text), E'\n' order by 1)
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where c.relkind = 'r' and n.nspname in ('public', 'private', 'auth', 'migration') and not (n.nspname = 'private' and c.relname = 'job_runs')"
}
before=$(counts)
psql "$db" -X -q -v phase=before -f guard.sql
psql "$db" -X -q -v run=rehearse -f seed.sql
DB_URL="$db" RUN_TAG=rehearse MINUTES="${MINUTES:-2}" node traffic.cjs   # needs pg (NODE_PATH)
psql "$db" -X -q -v run=rehearse -f close.sql
psql "$db" -X -q -v run=rehearse -f teardown.sql
after=$(counts)
if [ "$before" != "$after" ]; then
  echo "not ok - the teardown left something, or the run changed another Space:"; diff <(echo "$before") <(echo "$after") || true; exit 1
fi
echo "ok - every table is as it was before the run (apart from the close's job receipts)"
