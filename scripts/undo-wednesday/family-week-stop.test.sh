#!/usr/bin/env bash
# UNDO-WEDNESDAY with FAMILY-WEEK (20270222997620) in (Reviewer, #830 29 Dec 19:46): both ways stop before anything and
# change nothing; after 997620's own undo, both run as they do today and leave the same functions, columns and grants as on
# a database that never had 997620. The page commits as it goes, so each case runs on its own copy of a database that
# already has the six updates, 997620 and nothing later: made-up or empty, never a real one. The copies are dropped.
#   usage: family-week-stop.test.sh <with 997620> <without 997620> [psql connection options, e.g. "-h /tmp -p 55462 -U postgres"]
#   Both templates have the six updates and no later ones; the second never had 997620. Neither may have open connections.
set -u
template=${1:?a database with the six updates and 997620}
without=${2:?the same database without 997620}
conn=${3:-}
here=$(cd "$(dirname "$0")/../.." && pwd)
fail=0
q() { PGOPTIONS="-c client_min_messages=warning" psql $conn -X -q -At "$@"; }
t() { if [ "$2" = "$3" ]; then echo "ok - FAMILY-WEEK-STOP: $1"; else echo "not ok - FAMILY-WEEK-STOP: $1 (have: $2, want: $3)"; fail=1; fi; }
copy() { q -d postgres -c "drop database if exists $1" -c "create database $1 template ${2:-$template}" >/dev/null; }
drop() { q -d postgres -c "drop database if exists $1" >/dev/null; }
# What the page could change: every function, column, grant and trigger in public and private.
objects() {
  q -d "$1" -c "select md5(string_agg(x, '|' order by x)) from (
    select 'f ' || p.oid::regprocedure::text || md5(pg_get_functiondef(p.oid)) || coalesce(array_to_string(p.proacl, ','), '') as x
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private') and p.prokind in ('f', 'p')
    union all select 'c ' || table_schema || '.' || table_name || '.' || column_name || data_type from information_schema.columns where table_schema in ('public', 'private')
    union all select 'g ' || table_schema || '.' || table_name || '.' || column_name || grantee || privilege_type from information_schema.column_privileges
     where table_schema in ('public', 'private') and grantee in ('anon', 'authenticated', 'service_role')
    union all select 't ' || tgrelid::regclass::text || tgname || md5(pg_get_triggerdef(oid)) from pg_trigger where not tgisinternal) o"
}
page() { (cd "$here" && psql $conn -X -d "$1" -v way="$2" -f docs/runbooks/undo-wednesday.sql 2>&1); }

for way in solah everything; do
  db="uw_fws_stop_$way"; copy "$db"
  before=$(objects "$db"); out=$(page "$db" "$way"); after=$(objects "$db")
  t "$way, 997620 in: the page stops and names its undo" "$(echo "$out" | grep -c 'UNDO-WEDNESDAY: 20270222997620 (FAMILY-WEEK) is in. Undo it first')" "1"
  t "$way, 997620 in: nothing was changed" "$after" "$before"
  t "$way, 997620 in: the Family page still reads (the column is there)" "$(q -d "$db" -c "select count(*) from information_schema.columns where table_name = 'space_settings' and column_name = 'prayers_apart_from'")" "1"
  drop "$db"

  db="uw_fws_undone_$way"; copy "$db"
  q -d "$db" -v ON_ERROR_STOP=1 -f "$here/scripts/oneoff/2027-01-family-week-undo.sql" >/dev/null
  out=$(page "$db" "$way")
  t "$way, after 997620's undo: the page runs to the end" "$(echo "$out" | grep -c 'UNDO-WEDNESDAY: done.')" "1"
  t "$way, after 997620's undo: family_space no longer reads the dropped column" \
    "$(q -d "$db" -c "select position('prayers_apart_from' in pg_get_functiondef('public.family_space(uuid)'::regprocedure)) > 0")" "f"
  undone=$(objects "$db"); drop "$db"
  # The same way on a copy that never had 997620: what the page leaves today.
  db="uw_fws_never_$way"; copy "$db" "$without"
  page "$db" "$way" >/dev/null
  t "$way, after 997620's undo: the same as the page leaves without it" "$undone" "$(objects "$db")"
  drop "$db"
done
exit $fail
