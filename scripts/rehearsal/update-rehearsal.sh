#!/usr/bin/env bash
# UPDATE-REHEARSAL (#27, Reviewer 23 Dec): the night's database updates, applied to a copy of real data first.
#
#   scripts/rehearsal/update-rehearsal.sh <dump-dir> <applied-versions-file> <migrations-dir>
#
# Restores a dump (scripts/backup/dump.sh) into a throwaway local Supabase on this machine, then applies every migration
# in <migrations-dir> that the dumped project hasn't run (<applied-versions-file> lists those it has), in order, in ONE
# session, each in its own transaction, as `supabase db push` does. Everything is removed at the end.
#
# It prints ONLY counts, times, table names and error codes, never a value from a row:
#   - rows in every table before and after;
#   - for each migration: seconds taken, rows it inserted, updated and deleted in each table, and the tables it held an
#     ACCESS EXCLUSIVE lock on (flagged when the migration took over 2 seconds, the time a busy table would be blocked);
#   - on a failure: the migration, its line and the SQLSTATE code. psql runs with VERBOSITY sqlstate and
#     client_min_messages = error, and all of its own output goes to a file that is never printed.
#
# REHEARSAL_SKIP_RESTORE=1 skips the restore and uses the database already at REHEARSAL_DB_URL (for the local test).
set -euo pipefail
dump="${1:?usage: update-rehearsal.sh <dump-dir> <applied-versions-file> <migrations-dir>}"
applied="${2:?applied versions file}"
migrations="$(cd "${3:?migrations dir}" && pwd)"
repo="$(cd "$(dirname "$0")/../.." && pwd)"
work="$(mktemp -d)"
umask 077
DB_URL="${REHEARSAL_DB_URL:-postgresql://supabase_admin:postgres@127.0.0.1:54322/postgres}"
APP_URL="${REHEARSAL_APP_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"

cleanup() {
  if [ -z "${REHEARSAL_SKIP_RESTORE:-}" ] && [ -d "$work/scratch" ]; then
    (cd "$work/scratch" && supabase stop --no-backup >/dev/null 2>&1) || echo 'Scratch teardown failed'
  fi
  rm -rf "$work"
  echo 'Throwaway database and every file from the copy removed.'
}
trap cleanup EXIT

[ -s "$applied" ] || { echo "The list of applied versions is empty or missing." >&2; exit 1; }

# 1. Restore, as scripts/backup/restore-test.sh does for a full archive (Auth included).
if [ -z "${REHEARSAL_SKIP_RESTORE:-}" ]; then
  start=$(date +%s)
  mkdir "$work/scratch" && cd "$work/scratch"
  supabase init --force >/dev/null
  sed -i.bak 's/^major_version = .*/major_version = 17/' supabase/config.toml
  supabase start -x studio,realtime,imgproxy,edge-runtime,logflare,vector,supavisor,postgres-meta >/dev/null 2>&1 ||
    { echo 'Local Supabase startup failed'; exit 1; }
  psql "$DB_URL" -XAt -v ON_ERROR_STOP=1 -c "
    select table_schema || '.' || table_name || '.' || column_name
    from information_schema.columns where table_schema in ('auth','storage')" > "$work/catalog"
  python3 "$repo/scripts/backup/archive.py" "$work/catalog" < "$dump/data.sql" > "$work/data.sql"
  for owner in postgres supabase_admin; do
    for kind in tables sequences functions; do
      psql "$DB_URL" -q -c "alter default privileges for role $owner in schema public revoke all on $kind from anon, authenticated, service_role"
    done
  done
  psql "$DB_URL" --single-transaction -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate \
    --file "$dump/roles.sql" --file "$dump/schema.sql" --file "$dump/auth-triggers.sql" \
    --command 'SET session_replication_role = replica' --file "$work/data.sql" >"$work/import.log" 2>&1 || {
      grep -Eo '[a-z-]+[.]sql:[0-9]+: ERROR: +[A-Z0-9]{5}' "$work/import.log" | sed "s|$work/||" | tail -1 || true
      echo 'Restore failed.'
      exit 1
    }
  # The jobs, so a migration that reschedules one finds it, as on the project.
  if [ -s "$dump/cron-jobs.sql" ]; then
    psql "$APP_URL" -q -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate -f "$dump/cron-jobs.sql" >/dev/null 2>"$work/cron.log" ||
      { grep -Eo 'ERROR: +[A-Z0-9]{5}' "$work/cron.log" | tail -1; echo 'Restoring the jobs failed.'; exit 1; }
  fi
  rm -f "$work/data.sql"
  cd "$repo"
  echo "Restored in $(( $(date +%s) - start )) s."
fi

# 2. Rows in every table, by name only.
count_rows() {
  psql "$DB_URL" -XqAt -F' ' -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate -c "
    create or replace function pg_temp.rows_in(t regclass) returns bigint language plpgsql as \$\$
      declare n bigint; begin execute format('select count(*) from %s', t) into n; return n; end \$\$;
    select n.nspname || '.' || c.relname, pg_temp.rows_in(c.oid)
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where c.relkind in ('r', 'p') and not c.relispartition
       and n.nspname in ('public', 'private', 'auth', 'storage', 'migration')
     order by 1" 2>/dev/null
}
count_rows > "$work/before.txt"

# 3. The migrations the project hasn't run, in order.
: > "$work/pending.txt"
for f in "$migrations"/*.sql; do
  v="$(basename "$f")"; v="${v%%_*}"
  grep -qx "$v" "$applied" || echo "$f" >> "$work/pending.txt"
done
n=$(grep -c . "$work/pending.txt" || true)
echo "Applied on the project: $(grep -c . "$applied"). To apply now, in one session: $n."
[ "$n" -gt 0 ] || { echo 'Nothing to apply.'; exit 0; }

# 4. One session; each migration in its own transaction. Before each commit, what it changed and what it locked, from the
# database's own statistics, so no row is read. Markers go to one file; psql's own output to another, never printed.
{
  echo '\set ON_ERROR_STOP on'
  echo '\set VERBOSITY sqlstate'
  echo 'set client_min_messages = error;'
  while read -r f; do
    name="$(basename "$f")"
    echo "\\o | cat >> $work/marks.txt"
    echo "select 'START ' || '$name';"
    echo '\o'
    echo 'begin;'
    # The statistics hold what earlier transactions in this session did until they're flushed, so take the difference.
    echo 'create temp table rehearsal_before on commit drop as select relid, n_tup_ins, n_tup_upd, n_tup_del from pg_stat_xact_all_tables;'
    echo 'select extract(epoch from clock_timestamp()) as t0 \gset'
    echo "\\i $f"
    echo "\\o | cat >> $work/marks.txt"
    echo "select 'CHANGED ' || '$name' || ' ' || s.schemaname || '.' || s.relname
                 || ' +' || (s.n_tup_ins - coalesce(b.n_tup_ins, 0)) || ' ~' || (s.n_tup_upd - coalesce(b.n_tup_upd, 0))
                 || ' -' || (s.n_tup_del - coalesce(b.n_tup_del, 0))
            from pg_stat_xact_all_tables s left join rehearsal_before b on b.relid = s.relid
           where (s.n_tup_ins - coalesce(b.n_tup_ins, 0)) + (s.n_tup_upd - coalesce(b.n_tup_upd, 0)) + (s.n_tup_del - coalesce(b.n_tup_del, 0)) > 0
             and s.schemaname in ('public', 'private', 'auth', 'storage', 'migration') order by s.schemaname, s.relname;"
    echo "select 'LOCKED ' || '$name' || ' ' || n.nspname || '.' || c.relname
            from pg_locks l join pg_class c on c.oid = l.relation join pg_namespace n on n.oid = c.relnamespace
           where l.pid = pg_backend_pid() and l.mode = 'AccessExclusiveLock' and c.relkind in ('r', 'p')
             and n.nspname in ('public', 'private', 'auth', 'storage', 'migration') order by 1;"
    echo '\o'
    echo 'commit;'
    echo "\\o | cat >> $work/marks.txt"
    echo "select 'DONE ' || '$name' || ' ' || round((extract(epoch from clock_timestamp()) - :t0)::numeric, 2);"
    echo '\o'
  done < "$work/pending.txt"
} > "$work/driver.sql"

total_start=$(date +%s)
status=0
psql "$APP_URL" -X -q -A -t -f "$work/driver.sql" >"$work/psql.log" 2>&1 || status=$?
total=$(( $(date +%s) - total_start ))

# 5. The report: only the markers, a failure's place and code, and the counts.
echo
echo '| Migration | Seconds | Rows changed (table +inserted ~updated -deleted) | Exclusive locks |'
echo '|---|---|---|---|'
awk '
  $1 == "START" { order[++k] = $2 }
  $1 == "DONE" { secs[$2] = $3 }
  $1 == "CHANGED" { changed[$2] = changed[$2] (changed[$2] ? ", " : "") $3 " " $4 " " $5 " " $6 }
  $1 == "LOCKED" { locked[$2] = locked[$2] (locked[$2] ? ", " : "") $3 }
  END {
    for (i = 1; i <= k; i++) {
      m = order[i]; s = (m in secs) ? secs[m] : "failed"
      l = locked[m]; if (l != "" && s != "failed" && s + 0 > 2) l = "**over 2 s:** " l
      printf "| %s | %s | %s | %s |\n", m, s, (changed[m] ? changed[m] : "none"), (l ? l : "none")
    }
  }' "$work/marks.txt"
echo
if [ "$status" -ne 0 ]; then
  # Only the file, its line and the SQLSTATE: never the message, which can hold a value.
  grep -Eo '[0-9]{14}_[a-z0-9_]+[.]sql:[0-9]+: ERROR: +[A-Z0-9]{5}' "$work/psql.log" | tail -1 || echo 'The failure gave no code.'
  echo "FAILED after $total s. Nothing after the failing migration was applied; that migration was rolled back."
else
  echo "All $n applied in $total s."
fi

count_rows > "$work/after.txt"
echo
echo '| Table | Rows before | Rows after |'
echo '|---|---|---|'
join -a1 -a2 -e '-' -o '0,1.2,2.2' <(sort "$work/before.txt") <(sort "$work/after.txt") |
  awk '{ printf "| %s | %s | %s |\n", $1, $2, $3 }'
exit "$status"
