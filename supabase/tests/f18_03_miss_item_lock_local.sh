#!/usr/bin/env bash
# F18-03: a missed-day item's bail-out racing its review or its submission, in two real sessions.
# On main's schema the review or submit overwrites the bail-out (exit 1); with the F18-03
# migration the second action is refused and the coins stay matched to the item. Local
# disposable database only: commits synthetic rows with fresh ids; no remote parameter, app
# request, real identity or connector.
set -uo pipefail
db=${F18_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
failures=0; n=0
ok() { n=$((n+1)); echo "ok $n - $1"; }
not_ok() { n=$((n+1)); failures=$((failures+1)); echo "not ok $n - $1"; }

# A synthetic Space: A missed 10 Jan and owes a voice note (100 coins to bail out); she has 100.
# R1 and R2 are admins. Sets r, sp, A, R1, R2, note, file.
setup() {
  r=$(openssl rand -hex 4); sp="$r-0000-4000-8000-000000000001"; A="$r-0000-4000-8000-0000000000a1"
  R1="$r-0000-4000-8000-0000000000d1"; R2="$r-0000-4000-8000-0000000000d2"; file="$r-0000-4000-8000-0000000000aa"
  run -1 >/dev/null <<SQL
insert into auth.users (id, email) values ('$A', 'f18-03-$r-a@example.test'), ('$R1', 'f18-03-$r-r1@example.test'), ('$R2', 'f18-03-$r-r2@example.test');
update public.profiles set gender = 'sister', time_zone = 'UTC' where id in ('$A', '$R1', '$R2');
insert into public.spaces (id, slug, name) values ('$sp', 'f18-03-$r', 'F18-03, disposable');
insert into public.space_settings (space_id, miss_reflection_note, miss_buddy_note, blocked_day_is_missed) values ('$sp', true, false, false)
  on conflict (space_id) do update set miss_reflection_note = true, miss_buddy_note = false, blocked_day_is_missed = false;
insert into public.memberships (space_id, user_id, created_at, role) values
  ('$sp', '$A', '2030-01-01', 'member'), ('$sp', '$R1', '2030-01-01', 'admin'), ('$sp', '$R2', '2030-01-01', 'admin');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
  values ('$r-0000-4000-8000-0000000000f1', '$sp', '$A', '2030-01-01', 'faith', 'F18-03 goal', 30, 'days');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from)
  values ('$r-0000-4000-8000-0000000000e1', '$sp', '$A', '$r-0000-4000-8000-0000000000f1', 'F18-03 action', '2030-01-01');
insert into public.files (id, space_id, owner_id, kind, mime, size_bytes, duration_seconds)
  values ('$file', '$sp', '$A', 'reflection_note', 'audio/webm', 1000, 300);
insert into public.coin_ledger (space_id, user_id, amount, reason, key) values ('$sp', '$A', 100, 'F18-03 seed', 'seed');
select set_config('wmt.test_now', '2030-01-11 08:00+00', true) is null;
select private.close_member_day('$sp', '$A', '2030-01-10');
SQL
  note=$(run -c "select id from public.miss_items where space_id = '$sp' and member_id = '$A' and kind = 'reflection_note'")
}
as() { # $1 user, $2 sql: one call as that member, the way the app makes it
  run <<SQL
begin;
select set_config('wmt.test_now', '2030-01-11 09:30+00', true) is null;
select set_config('request.jwt.claims', json_build_object('sub', '$1', 'role', 'authenticated')::text, true) is null;
set local role authenticated;
select 'done: ' || coalesce(($2)::text, '');
commit;
SQL
}
# Session one runs $2 as $1 and holds its transaction for 3 s; session two then runs $4 as $3.
race() {
  local o; o=$(mktemp)
  run > "$o" 2>&1 <<SQL &
begin;
select set_config('application_name', 'f18-03-$r', true) is null;
select set_config('wmt.test_now', '2030-01-11 09:30+00', true) is null;
select set_config('request.jwt.claims', json_build_object('sub', '$1', 'role', 'authenticated')::text, true) is null;
set local role authenticated;
select 'done: ' || coalesce(($2)::text, '');
select pg_sleep(3);
commit;
SQL
  local p=$!
  for i in $(seq 1 80); do
    [ "$(run -c "select exists(select from pg_stat_activity where application_name = 'f18-03-$r' and wait_event = 'PgSleep')")" = t ] && break
    sleep .1
  done
  two_out=$(as "$3" "$4" 2>&1); two_rc=$?
  wait $p; one_rc=$?; one_out=$(cat "$o")
  echo "#   one: exit $one_rc $(grep -E '^done|ERROR' <<<"$one_out" | tr '\n' ' ')"
  echo "#   two: exit $two_rc $(grep -E '^done|ERROR' <<<"$two_out" | tr '\n' ' ')"
}
state() { run -c "select status || case when bailed_at is null then '' else ', bailed_at set' end from public.miss_items where id = '$note'"; }
bail_net() { run -c "select coalesce(sum(amount), 0) from public.coin_ledger where space_id = '$sp' and (key = 'bail:$note' or key like 'bail:$note:c%')"; }

echo "# 1. A bails out her submitted note while an admin confirms it"
setup
as "$A" "public.submit_miss_item('$note', '$file')" >/dev/null
race "$A" "public.bail_out_miss_item('$note')" "$R1" "public.review_miss_item('$note', true, null)"
st=$(state); net=$(bail_net)
echo "#   note: $st; bail-out coins: $net"
if [ $one_rc -eq 0 ] && grep -q 'not_submitted' <<<"$two_out" && [ "$st" = 'bailed_out, bailed_at set' ] && [ "$net" = -100 ]; then
  ok "F18-03: a confirm at the moment of a bail-out is refused (not_submitted); the note stays bailed out"
else not_ok "F18-03: the confirm overwrote the bail-out: $st, with $net coins charged"; fi

echo "# 2. A bails out an open note while submitting it from another device"
setup
race "$A" "public.bail_out_miss_item('$note')" "$A" "public.submit_miss_item('$note', '$file')"
st=$(state); net=$(bail_net)
echo "#   note: $st; bail-out coins: $net"
if [ $one_rc -eq 0 ] && grep -q 'not_open' <<<"$two_out" && [ "$st" = 'bailed_out, bailed_at set' ] && [ "$net" = -100 ]; then
  ok "F18-03: a submit at the moment of a bail-out is refused (not_open); the note stays bailed out"
else not_ok "F18-03: the submit overwrote the bail-out: $st, with $net coins charged"; fi

echo "# 3. Two admins decide on the same note at once (confirm, ask again)"
setup
as "$A" "public.submit_miss_item('$note', '$file')" >/dev/null
race "$R1" "public.review_miss_item('$note', true, null)" "$R2" "public.review_miss_item('$note', false, 'F18-03 synthetic')"
st=$(state); audits=$(run -c "select count(*) from public.audit_log where target_id = '$note' and action like 'miss_item.%'")
echo "#   note: $st; review audit rows: $audits"
if [ $one_rc -eq 0 ] && grep -q 'not_submitted' <<<"$two_out" && [ "$st" = confirmed ] && [ "$audits" = 1 ]; then
  ok "F18-03: the second reviewer is refused (not_submitted); one decision, one audit row"
else not_ok "F18-03: both decisions applied: the note ended $st, with $audits audit rows"; fi

echo "1..$n"
exit $(( failures > 0 ))
