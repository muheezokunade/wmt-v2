#!/usr/bin/env bash
# PRAYERS-APART (Reviewer, #830 27 Dec 18:19): prayers-apart-date.sql and its way back on a real database, every case in
# its own transaction, rolled back. A refusal stops the transaction, and each script is one statement, so it changes nothing. Made-up members only. Runs in the race tests job, after the migrations.
#   0a: in Lagos.  0b: in Kuala Lumpur.
set -u
db=${1:-${PRETEND_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}}
here=$(cd "$(dirname "$0")" && pwd)
set_it="$here/prayers-apart-date.sql"
back="$here/prayers-apart-date-back.sql"
fail=0
t() { if [ "$2" = "$3" ]; then echo "ok - PRAYERS-APART-DATE: $1"; else echo "not ok - PRAYERS-APART-DATE: $1 (have: $2, want: $3)"; fail=1; fi; }

fixtures() {   # $1: SQL to run before the scripts (closes, a date)
  cat <<SQL
\set ON_ERROR_STOP on
begin;
select set_config('wmt.test_now', '2026-12-20 12:00+00', true);
insert into auth.users (id, email) select ('e7d00000-0000-4000-8000-0000000000' || x)::uuid, 'pad-' || x || '@example.test'
  from unnest(array['0a','0b']) x;
update public.profiles set time_zone = case when id::text like '%0a' then 'Africa/Lagos' else 'Asia/Kuala_Lumpur' end
 where id::text like 'e7d00000-%';
insert into public.spaces (id, slug, name) select 'e7d00000-0000-4000-8000-0000000000f1', 'wmt', 'Made-up WMT'
 where not exists (select 1 from public.spaces where slug = 'wmt');
insert into public.space_settings (space_id, salah_built_in) select id, true from public.spaces where slug = 'wmt' on conflict do nothing;
insert into public.memberships (space_id, user_id, role, status)
select (select id from public.spaces where slug = 'wmt'), ('e7d00000-0000-4000-8000-0000000000' || x)::uuid, 'member', 'active'
  from unnest(array['0a','0b']) x;
create function pg_temp.close_at(p_at text, p_who text, p_day date) returns void language plpgsql as \$f\$
begin
  perform set_config('wmt.test_now', p_at, true);
  perform private.close_member_day((select id from public.spaces where slug = 'wmt'), ('e7d00000-0000-4000-8000-0000000000' || p_who)::uuid, p_day);
end \$f\$;
$1
SQL
}
now() { cat <<'SQL'
select 'NOW ' || coalesce((select prayers_apart_from::text from public.space_settings where space_id = (select id from public.spaces where slug = 'wmt')), 'none');
SQL
}
run() {   # before, scripts..., then
  local before=$1; shift
  { fixtures "$before"; for f in "$@"; do [ -f "$f" ] && echo "\\i $f" || echo "$f"; done; now; echo "rollback;"; } | psql "$db" -X -q -At 2>&1
}
thursday="select pg_temp.close_at('2026-12-31 22:10+00', '0a', '2026-12-31'); select pg_temp.close_at('2026-12-31 22:10+00', '0b', '2026-12-31');"

out=$(run "$thursday" "$set_it")
t 'Thursday 23:10 Lagos, 31 December closed for both: set to 1 January' "$(grep '^NOW' <<<"$out")" 'NOW 2027-01-01'
t 'it prints before and after' "$(grep -c 'before: prayers_apart_from = not set; latest closed day in WMT: 2026-12-31 (2 members)\|after: prayers_apart_from = 2027-01-01' <<<"$out")" '2'

out=$(run "$thursday" "$set_it" "$set_it")
t 'run twice: refused the second time (one statement, so nothing changes)' "$(grep -c 'the date is already set (2027-01-01)' <<<"$out")" '1'

out=$(run "$thursday select pg_temp.close_at('2027-01-01 15:10+00', '0b', '2027-01-01');" "$set_it")
t 'once a day from 1 January has closed (Kuala Lumpur): refused' "$(grep -c 'a day from 1 January has already closed in WMT (2027-01-01)' <<<"$out")" '1'

out=$(run "$thursday" "$set_it" "$back")
t 'the way back clears it before 1 January closes' "$(grep '^NOW' <<<"$out")" 'NOW none'

out=$(run "$thursday" "$set_it" "select pg_temp.close_at('2027-01-01 15:10+00', '0b', '2027-01-01');" "$back")
t 'the way back refuses once 1 January has closed somewhere' "$(grep -c 'prayers_apart_started' <<<"$out")" '1'

out=$(run "$thursday" "$back")
t 'the way back with no date: refused, nothing changes' "$(grep -c 'the date is not set; nothing to clear' <<<"$out")" '1'

t 'no name in what it prints' "$(grep -ci 'pad-\|@example' <<<"$(run "$thursday" "$set_it" "$back" | grep -v '^NOW')")" '0'
exit $fail
