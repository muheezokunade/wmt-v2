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

# Production's log is public. How many people have a fee due, a payment or a plan says what the group takes in, so those
# numbers are printed as "some": every number in a payment job's row, and a payment table's in any row. Staging prints them.
money_hidden() {
  if [ "${REHEARSAL_TARGET:-}" != production ]; then cat; return; fi
  sed -E \
    -e 's/((public|private)[.][a-z_]*(subscription|payment|receipt|refund|renewal|charge|invoice|card)[a-z_]*) [+][0-9]+ ~[0-9]+ -[0-9]+/\1 some/g' \
    -e 's/^([|] (public|private)[.][a-z_]*(subscription|payment|receipt|refund|renewal|charge|invoice|card)[a-z_]*) [|] [0-9-]+ [|] [0-9-]+ [|]$/\1 | some | changed |/' \
    -e 's#([a-z0-9_-]+/[a-z0-9_-]*(renewal|payment|trial|membership|fee|refund|card)[a-z0-9_-]*) [0-9]+#\1 some#g' \
    -e '/^[|] [a-z0-9-]*(renewal|payment|trial|membership|fee|refund)[a-z0-9-]* [|]/{s/ [+][0-9]+ ~[0-9]+ -[0-9]+/ some/g;s#([a-z0-9_-]+/[a-z0-9_-]+) [0-9]+#\1 some#g;}'
}

# FRIDAY-CLOSE (Reviewer, #830 29 Dec 20:45): with REHEARSAL_WALK=first-close, the first close of the prayers apart is
# walked on the copy in place of step 6: its jobs, on the made-up clock from Thursday noon to Saturday 07:00 Lagos
# (scripts/rehearsal/first-close-walk.sh). REHEARSAL_WALK_ONEOFF is the folder with the date and evening scripts, from the
# commit whose updates were applied. Unset or "none": nothing in this script changes.
case "${REHEARSAL_WALK:-none}" in none | first-close) ;; *) echo "Unknown walk: ${REHEARSAL_WALK}"; exit 1 ;; esac
walk_instead() {
  [ "${REHEARSAL_WALK:-none}" = first-close ] || return 0
  set +e
  APP_URL="$APP_URL" DB_URL="$DB_URL" bash "$repo/scripts/rehearsal/first-close-walk.sh" \
    "${REHEARSAL_WALK_ONEOFF:?the folder with prayers-apart-date.sql and prayers-apart-eve.sql}" | money_hidden
  exit "${PIPESTATUS[0]}"
}

# 1. Restore, as scripts/backup/restore-test.sh does for a full archive (Auth included). A failed step says which step it
# was, with the code only (#815 review, change 4).
failed() { echo "Failed at: $1${2:+ ($2)}"; exit 1; }
code_of() { grep -Eo 'ERROR: +[A-Z0-9]{5}' "$1" 2>/dev/null | tail -1 | grep -Eo '[A-Z0-9]{5}$' || true; }
if [ -z "${REHEARSAL_SKIP_RESTORE:-}" ]; then
  start=$(date +%s)
  mkdir "$work/scratch" && cd "$work/scratch"
  supabase init --force >/dev/null 2>&1 || failed 'making the throwaway project'
  sed -i.bak 's/^major_version = .*/major_version = 17/' supabase/config.toml
  supabase start -x studio,realtime,imgproxy,edge-runtime,logflare,vector,supavisor,postgres-meta >/dev/null 2>&1 ||
    failed 'starting the throwaway Supabase'
  psql "$DB_URL" -XAt -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate -c "
    select table_schema || '.' || table_name || '.' || column_name
    from information_schema.columns where table_schema in ('auth','storage')" > "$work/catalog" 2>"$work/step.log" ||
    failed 'reading the throwaway Auth columns' "$(code_of "$work/step.log")"
  python3 "$repo/scripts/backup/archive.py" "$work/catalog" < "$dump/data.sql" > "$work/data.sql" 2>/dev/null ||
    failed 'matching the data to the throwaway Auth version'
  for owner in postgres supabase_admin; do
    for kind in tables sequences functions; do
      psql "$DB_URL" -q -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate \
        -c "alter default privileges for role $owner in schema public revoke all on $kind from anon, authenticated, service_role" \
        >/dev/null 2>"$work/step.log" || failed 'setting default privileges' "$(code_of "$work/step.log")"
    done
  done
  psql "$DB_URL" --single-transaction -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate \
    --file "$dump/roles.sql" --file "$dump/schema.sql" --file "$dump/auth-triggers.sql" \
    --command 'SET session_replication_role = replica' --file "$work/data.sql" >"$work/import.log" 2>&1 || {
      at=$(grep -Eo '[a-z-]+[.]sql:[0-9]+: ERROR: +[A-Z0-9]{5}' "$work/import.log" | sed "s|$work/||" | tail -1 || true)
      failed 'loading the dump' "${at:-no code}"
    }
  rm -f "$work/data.sql"
  # The jobs must not run on the copy (#815 review, change 1): they'd change the rows being counted and hold locks that
  # look like the migrations' own. Switch pg_cron's jobs off first, check it, and only then put the jobs back.
  psql "$DB_URL" -Xq -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate -c 'alter system set cron.launch_active_jobs = off' \
    -c 'select pg_reload_conf()' >/dev/null 2>"$work/step.log" || failed 'switching the scheduled jobs off' "$(code_of "$work/step.log")"
  sleep 1
  [ "$(psql "$DB_URL" -XAt -c "select current_setting('cron.launch_active_jobs', true)" 2>/dev/null)" = off ] ||
    failed 'switching the scheduled jobs off' 'still on'
  if [ -s "$dump/cron-jobs.sql" ]; then
    psql "$APP_URL" -q -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate -f "$dump/cron-jobs.sql" >/dev/null 2>"$work/step.log" ||
      failed 'putting the scheduled jobs back' "$(code_of "$work/step.log")"
  fi
  cd "$repo"
  echo "Restored in $(( $(date +%s) - start )) s. Scheduled jobs are switched off on the copy."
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
[ "$n" -gt 0 ] || { echo 'Nothing to apply.'; walk_instead; exit 0; }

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
  }' "$work/marks.txt" | money_hidden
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
echo '| Table | Rows before | Rows after the updates |'
echo '|---|---|---|'
# Production's log is public and its people are real (#815 review): only the tables whose count changed, then how many
# others didn't. Totals of accounts, payments or posts stay out of it. Staging prints every table.
join -a1 -a2 -e '-' -o '0,1.2,2.2' <(sort "$work/before.txt") <(sort "$work/after.txt") |
  awk -v only_changed="$([ "${REHEARSAL_TARGET:-}" = production ] && echo 1)" '
    only_changed && $2 == $3 { same++; next }
    { printf "| %s | %s | %s |\n", $1, $2, $3 }
    END { if (only_changed) printf "\n%d other tables unchanged.\n", same }' | money_hidden
[ "$status" -eq 0 ] || exit "$status"

# FRIDAY-CLOSE: the walk, in place of step 6 (it runs the jobs itself).
walk_instead

# 6. The first night on the copy (#815 review, change 3): each scheduled job's command once, by hand, in the order the
# jobs were made (cron.job's id). Seconds, an error's code, rows changed in each table, and the notifications it queued,
# counted by kind and by the first part of their dedupe key only. A job that fails is rolled back and the next one runs.
psql "$APP_URL" -XAt -F $'\t' -v ON_ERROR_STOP=1 -c "select jobname, command from cron.job where active order by jobid" \
  > "$work/jobs.tsv" 2>/dev/null || { echo 'Could not read the scheduled jobs.'; exit 1; }
if [ ! -s "$work/jobs.tsv" ]; then echo; echo 'No scheduled jobs on the copy.'; exit 0; fi
# The night they'd run on: REHEARSAL_NIGHT, or the next 23:15 in Lagos, through the app's own clock (private.rules_now
# reads wmt.test_now), so the day closes and its notices are queued as on the real night.
night=$(psql "$APP_URL" -XAt -v ON_ERROR_STOP=1 -c "
  select coalesce(nullif('${REHEARSAL_NIGHT:-}', '')::timestamptz,
    (select case when t > now() then t else t + interval '1 day' end
       from (select (date_trunc('day', now() at time zone 'Africa/Lagos') + interval '23 hours 15 minutes') at time zone 'Africa/Lagos' as t) x))" 2>/dev/null) ||
  { echo 'Could not work out the night.'; exit 1; }
: > "$work/jobmarks.txt"
{
  echo '\set ON_ERROR_STOP off'
  echo '\set VERBOSITY sqlstate'
  echo 'set client_min_messages = error;'
  echo "set wmt.test_now = '$night';"
  # A dedupe key's first part, or a kind, is printed only when it's a plain word, never a name, an id or a whole key.
  echo "create function pg_temp.plain_word(p text) returns text language sql immutable as \$\$
          select case when p ~ '^[a-z][a-z0-9_-]{0,30}\$' and p !~ '^[0-9a-f]{8}-[0-9a-f]{4}-' then p
                      when coalesce(p, '') = '' then '' else 'other' end \$\$;"
  # Only the part before a ':' can be a word the code chose. A key with no ':' could be anything, so it's 'other'.
  echo "create function pg_temp.key_prefix(k text) returns text language sql immutable as \$\$
          select case when k is null or k = '' then '' when strpos(k, ':') = 0 then 'other'
                      else pg_temp.plain_word(split_part(k, ':', 1)) end \$\$;"
  i=0
  while IFS=$'\t' read -r job command; do
    i=$((i + 1))
    printf '%s\n' "$command" > "$work/job-$i.sql"
    echo "\\o | cat >> $work/jobmarks.txt"
    echo "select 'START ' || '$job';"
    echo '\o'
    echo 'begin;'
    echo 'create temp table rehearsal_before on commit drop as select relid, n_tup_ins, n_tup_upd, n_tup_del from pg_stat_xact_all_tables;'
    echo "create temp table rehearsal_notes on commit drop as select pg_temp.plain_word(kind) as kind, pg_temp.key_prefix(dedupe_key) as prefix, count(*) as n from public.notifications group by 1, 2;"
    echo 'select extract(epoch from clock_timestamp()) as t0, (select coalesce(max(id), 0) from private.job_runs) as runs0 \gset'
    echo "\\i $work/job-$i.sql"
    echo '\if :ERROR'
    echo '  rollback;'
    echo "  \\o | cat >> $work/jobmarks.txt"
    echo "  select 'FAILED ' || '$job' || ' ' || :'LAST_ERROR_SQLSTATE';"
    echo '  \o'
    echo '\else'
    echo "  \\o | cat >> $work/jobmarks.txt"
    echo "  select 'CHANGED ' || '$job' || ' ' || s.schemaname || '.' || s.relname
                 || ' +' || (s.n_tup_ins - coalesce(b.n_tup_ins, 0)) || ' ~' || (s.n_tup_upd - coalesce(b.n_tup_upd, 0))
                 || ' -' || (s.n_tup_del - coalesce(b.n_tup_del, 0))
            from pg_stat_xact_all_tables s left join rehearsal_before b on b.relid = s.relid
           where (s.n_tup_ins - coalesce(b.n_tup_ins, 0)) + (s.n_tup_upd - coalesce(b.n_tup_upd, 0)) + (s.n_tup_del - coalesce(b.n_tup_del, 0)) > 0
             and s.schemaname in ('public', 'private', 'auth', 'storage', 'migration') order by s.schemaname, s.relname;"
    echo "  select 'NOTES ' || '$job' || ' ' || a.kind || '/' || (case when a.prefix = '' then '-' else a.prefix end) || ' ' || (a.n - coalesce(b.n, 0))
            from (select pg_temp.plain_word(kind) as kind, pg_temp.key_prefix(dedupe_key) as prefix, count(*) as n from public.notifications group by 1, 2) a
            left join rehearsal_notes b on b.kind = a.kind and b.prefix = a.prefix
           where a.n - coalesce(b.n, 0) <> 0 order by 1;"
    echo '  \o'
    echo '  commit;'
    echo "  \\o | cat >> $work/jobmarks.txt"
    echo "  select 'DONE ' || '$job' || ' ' || round((extract(epoch from clock_timestamp()) - :t0)::numeric, 2);"
    # run_job catches a job's error and records it, so a failed job looks like it went through. Its record says.
    echo "  select 'RECORDED ' || '$job' || ' ' || coalesce(error_code, '?') from private.job_runs where id > :runs0 and not ok;"
    echo '  \o'
    echo '\endif'
  done < "$work/jobs.tsv"
} > "$work/jobs.sql"
psql "$APP_URL" -X -q -A -t -f "$work/jobs.sql" >"$work/jobs.log" 2>&1 || true
echo
echo "**The first night, on the copy, at $night by the app's clock:** each scheduled job once, in the order the jobs were made."
echo
echo '| Job | Seconds | Rows changed (table +inserted ~updated -deleted) | Notifications queued (kind/dedupe prefix count) |'
echo '|---|---|---|---|'
awk '
  $1 == "START" { order[++k] = $2 }
  $1 == "DONE" { secs[$2] = $3 }
  $1 == "FAILED" { secs[$2] = "failed: " $3; bad = 1 }
  $1 == "RECORDED" { failed[$2] = $3 }
  $1 == "CHANGED" { changed[$2] = changed[$2] (changed[$2] ? ", " : "") $3 " " $4 " " $5 " " $6 }
  $1 == "NOTES" { notes[$2] = notes[$2] (notes[$2] ? ", " : "") $3 " " $4 }
  END {
    for (i = 1; i <= k; i++) {
      j = order[i]
      t = (j in secs) ? secs[j] : "stopped"; if (j in failed) t = t " (**its own error: " failed[j] "**)"
      printf "| %s | %s | %s | %s |\n", j, t, (changed[j] ? changed[j] : "none"), (notes[j] ? notes[j] : "none")
    }
  }' "$work/jobmarks.txt" | money_hidden
exit 0
