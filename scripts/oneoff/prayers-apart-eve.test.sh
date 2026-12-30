#!/usr/bin/env bash
# PRAYERS-APART (Reviewer, #830 27 Dec 18:13): scripts/oneoff/prayers-apart-eve.sql on a real database, every case in its
# own transaction, rolled back. Made-up members only. Runs in the race tests job, after the migrations.
#   a: active.  p: paused over 1 January.  q: paused until 31 December.  c: a cancelled pause over 1 January.  l: left.
set -u
db=${1:-${PRETEND_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}}
here=$(cd "$(dirname "$0")" && pwd)
script="$here/prayers-apart-eve.sql"
fail=0
t() { if [ "$2" = "$3" ]; then echo "ok - PRAYERS-APART-EVE: $1"; else echo "not ok - PRAYERS-APART-EVE: $1 (have: $2, want: $3)"; fail=1; fi; }

fixtures() {   # $1: the date to set ('' for none); $2: the clock
  cat <<SQL
\set ON_ERROR_STOP on
begin;
select set_config('wmt.test_now', '2026-12-20 12:00+00', true);
insert into auth.users (id, email) select ('e7e00000-0000-4000-8000-0000000000' || x)::uuid, 'pae-' || x || '@example.test'
  from unnest(array['0a','0b','0c','0d','0e']) x;
insert into public.spaces (id, slug, name) select 'e7e00000-0000-4000-8000-0000000000f1', 'wmt', 'Made-up WMT'
 where not exists (select 1 from public.spaces where slug = 'wmt');
insert into public.space_settings (space_id) select id from public.spaces where slug = 'wmt' on conflict do nothing;
insert into public.memberships (space_id, user_id, role, status)
select (select id from public.spaces where slug = 'wmt'), ('e7e00000-0000-4000-8000-0000000000' || x)::uuid, 'member', s
  from (values ('0a', 'active'), ('0b', 'active'), ('0c', 'active'), ('0d', 'active'), ('0e', 'left')) v (x, s);
insert into public.pauses (space_id, user_id, start_day, end_day, cancelled_at)
select (select id from public.spaces where slug = 'wmt'), ('e7e00000-0000-4000-8000-0000000000' || x)::uuid, s::date, e::date, c::timestamptz
  from (values ('0b', '2026-12-28', '2027-01-03', null), ('0c', '2026-12-28', '2026-12-31', null),
               ('0d', '2026-12-30', '2027-01-05', '2026-12-29 10:00+00')) v (x, s, e, c);
$( [ -n "$1" ] && echo "update public.space_settings set prayers_apart_from = '$1' where space_id = (select id from public.spaces where slug = 'wmt');" )
select set_config('wmt.test_now', '$2', true);
SQL
}
told() { cat <<'SQL'
select 'TOLD ' || coalesce(string_agg(right(n.user_id::text, 2), ',' order by n.user_id::text), '') || ' ' || bool_and(n.urgent)
  from public.notifications n where n.dedupe_key = 'prayers-apart-eve:2026-12-31' and n.user_id::text like 'e7e00000-%';
SQL
}
run() {   # date, clock, extra SQL after the script
  { fixtures "$1" "$2"; echo "\\i $script"; echo "$3"; told; echo "rollback;"; } | psql "$db" -X -q -At -v ON_ERROR_STOP=1 2>&1
}

out=$(run 2027-01-01 '2026-12-31 18:00+00' '')
t 'on 31 December: the active, the pause ending on the 31st and the cancelled pause are told; urgent' \
  "$(grep '^TOLD' <<<"$out")" 'TOLD 0a,0c,0d true'
t 'the counts: 4 active, 1 left out, 3 to be told, 3 new' \
  "$(grep -o '4 active members, 1 left out (paused over 1 January), 3 to be told; 0 notices before this run, 3 now (3 new)' <<<"$out" | head -1)" \
  '4 active members, 1 left out (paused over 1 January), 3 to be told; 0 notices before this run, 3 now (3 new)'
t 'nobody paused over 1 January and nobody who left' "$(grep -c '^TOLD.*\(0b\|0e\)' <<<"$out")" '0'

out=$(run 2027-01-01 '2026-12-31 18:00+00' "\\i $script")
t 'run twice: nothing more' "$(grep -c '3 now (0 new)' <<<"$out") $(grep '^TOLD' <<<"$out")" '1 TOLD 0a,0c,0d true'

out=$(run '' '2026-12-31 18:00+00' '')
t 'the date not set: refused, nobody told' "$(grep -c 'prayers_apart_from is not set, not 2027-01-01' <<<"$out")" '1'

out=$(run 2027-01-02 '2026-12-31 18:00+00' '')
t 'another date set: refused' "$(grep -c 'prayers_apart_from is 2027-01-02, not 2027-01-01' <<<"$out")" '1'

out=$(run 2027-01-01 '2026-12-30 18:00+00' '')
t 'on 30 December: refused' "$(grep -c 'it is 2026-12-30 in Lagos' <<<"$out")" '1'

out=$(run 2027-01-01 '2026-12-31 23:30+00' '')
t 'at 11:30pm UTC, already 1 January in Lagos: refused' "$(grep -c 'it is 2027-01-01 in Lagos' <<<"$out")" '1'

t 'no name in what it prints' "$(grep -ci 'pae-\|@example' <<<"$(run 2027-01-01 '2026-12-31 18:00+00' '' | grep -v '^TOLD')")" '0'
exit $fail
