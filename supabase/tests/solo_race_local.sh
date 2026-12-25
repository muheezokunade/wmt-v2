#!/usr/bin/env bash
# SOLO (920000; Reviewer, #830 07:57): two admins pair the same member at the same moment, in two real SQL sessions. The first
# holds its transaction open for 3 s. One current buddy each, always: the second is refused (pair_changed), never a second pair.
#   a) pair_buddies (across families) against set_buddy_pair (inside a family): two different functions, one lock.
#   b) pair_buddies against pair_buddies.
# And (Reviewer, #830 19:57) solo against a family change, with the same locks in the same order, so neither deadlocks:
#   c) add_family_member, then set_member_solo: the second sees the member was moved and is refused (member_changed).
#   d) set_member_solo, then add_family_member: both go through; the member ends in the family and is no longer solo.
#   e) move_family_member, then set_member_solo: refused (member_changed); the member is in the new family, not solo.
# Local disposable database only: it commits made-up rows. Usage: supabase/tests/solo_race_local.sh [database url]
set -euo pipefail
db="${1:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$db" in *127.0.0.1*|*localhost*) ;; *) echo "Local database only"; exit 2 ;; esac
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
u() { printf '86100000-0000-4000-8000-%012d' "$1"; }
S=$(u 900); F=$(u 902); G=$(u 903); A=$(u 1); B1=$(u 21); B2=$(u 22); B3=$(u 23); S1=$(u 31); W=$(u 41)
run <<SQL
set session_replication_role = replica;
insert into auth.users (id, email) values ('$A','race-1@example.test'),('$B1','race-21@example.test'),('$B2','race-22@example.test'),('$B3','race-23@example.test'),('$S1','race-31@example.test'),('$W','race-41@example.test') on conflict do nothing;
insert into public.spaces (id, slug, name) values ('$S', 'solo-race', 'SOLO race, disposable') on conflict do nothing;
insert into public.space_settings (space_id) values ('$S') on conflict do nothing;
insert into public.profiles (id, first_name, gender, time_zone) values ('$A','Owner','brother','Africa/Lagos'),('$B1','Bisi','sister','Africa/Lagos'),
  ('$B2','Bola','sister','Africa/Lagos'),('$B3','Bimpe','sister','Africa/Lagos'),('$S1','Sade','sister','Africa/Lagos'),('$W','Wura','sister','Africa/Lagos')
  on conflict (id) do update set gender = excluded.gender, first_name = excluded.first_name;
insert into public.memberships (space_id, user_id, role, status) values ('$S','$A','owner','active'),('$S','$B1','member','active'),('$S','$B2','member','active'),
  ('$S','$B3','member','active'),('$S','$S1','member','active'),('$S','$W','member','active') on conflict do nothing;
update public.memberships set solo_since = '2026-12-01' where space_id = '$S' and user_id = '$S1';
insert into public.buddy_families (id, space_id, name) values ('$F', '$S', 'F2'),('$G', '$S', 'G2') on conflict do nothing;
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values ('$S','$F','$B1','2026-12-01'),('$S','$F','$B2','2026-12-01'),('$S','$F','$B3','2026-12-01') on conflict do nothing;
SQL
as_admin="select set_config('request.jwt.claims', json_build_object('sub', '$A', 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;"
live() { run -c "select count(*) from public.buddy_pairs where space_id = '$S' and ended_on is null and kind = 'buddy' and '$1' in (member_a, member_b)"; }
clear() { run -c "delete from public.buddy_pairs where space_id = '$S'"; }
status=0
k=0
race() {
  local name="$1" first="$2" second="$3"
  k=$((k+1))
  clear
  run <<SQL > /tmp/solo-race-first.log 2>&1 &
begin; $as_admin select ($first) is not null; select pg_sleep(3); commit;
SQL
  local p=$!
  sleep 1
  local said
  said=$(run <<SQL 2>&1 || true
begin; $as_admin select ($second) is not null; commit;
SQL
)
  wait "$p" || true
  local n; n=$(live "$B2")
  if [ "$n" = 1 ] && echo "$said" | grep -q pair_changed; then echo "ok $k - SOLO $name: one buddy, the second refused (pair_changed)"; else echo "not ok $k - SOLO $name: $n current buddies; second said: $(echo "$said" | tail -1)"; status=1; fi
}
race "a) pair_buddies, then set_buddy_pair" "public.pair_buddies('$S', '$S1', '$B2')" "public.set_buddy_pair('$F', '$B1', '$B2', 'buddy', '{}')"
race "b) pair_buddies, then pair_buddies" "public.pair_buddies('$S', '$S1', '$B2')" "public.pair_buddies('$S', '$B3', '$B2')"
# c) to e): the second session's word, and where the member is afterwards (current families, solo or not).
where_is() { run -c "select (select count(*) from public.buddy_family_members where space_id = '$S' and user_id = '$1' and left_on is null)
  || ':' || coalesce((select family_id::text from public.buddy_family_members where space_id = '$S' and user_id = '$1' and left_on is null limit 1), '-')
  || ':' || (select (solo_since is not null)::text from public.memberships where space_id = '$S' and user_id = '$1')"; }
reset_w() { run -c "set session_replication_role = replica; delete from public.buddy_family_members where space_id = '$S' and user_id = '$W'; update public.memberships set solo_since = null where space_id = '$S' and user_id = '$W';"; }
family_race() {
  local name="$1" first="$2" second="$3" want_said="$4" want_where="$5" who="$6"
  k=$((k+1))
  run <<SQL > /tmp/solo-race-first.log 2>&1 &
begin; $as_admin select ($first) is null; select pg_sleep(3); commit;
SQL
  local p=$!
  sleep 1
  local said
  said=$(run <<SQL 2>&1 || true
begin; $as_admin select ($second) is null; commit;
SQL
)
  wait "$p" || true
  local first_said; first_said=$(cat /tmp/solo-race-first.log)
  local at; at=$(where_is "$who")
  if echo "$first_said $said" | grep -qi deadlock; then echo "not ok $k - SOLO $name: a deadlock"; status=1
  elif [ -n "$want_said" ] && ! echo "$said" | grep -q "$want_said"; then echo "not ok $k - SOLO $name: second said $(echo "$said" | tail -1)"; status=1
  elif [ -z "$want_said" ] && echo "$said" | grep -q ERROR; then echo "not ok $k - SOLO $name: second refused: $(echo "$said" | tail -1)"; status=1
  elif [ "$at" != "$want_where" ]; then echo "not ok $k - SOLO $name: member at $at, wanted $want_where"; status=1
  else echo "ok $k - SOLO $name${want_said:+ (second refused: $want_said)}, the member in one family, not solo"; fi
}
reset_w
family_race "c) add_family_member, then set_member_solo" "public.add_family_member('$F', '$W')" "public.set_member_solo('$S', '$W', true)" member_changed "1:$F:false" "$W"
reset_w
family_race "d) set_member_solo, then add_family_member" "public.set_member_solo('$S', '$W', true)" "public.add_family_member('$F', '$W')" "" "1:$F:false" "$W"
family_race "e) move_family_member, then set_member_solo" "public.move_family_member('$B3', '$G', 'race test')" "public.set_member_solo('$S', '$B3', true)" member_changed "1:$G:false" "$B3"
echo "1..$k"
clear
run -c "set session_replication_role = replica; delete from public.buddy_family_members where space_id = '$S'; delete from public.buddy_families where space_id = '$S'; delete from public.memberships where space_id = '$S'; delete from public.space_settings where space_id = '$S'; delete from public.spaces where id = '$S';"
exit $status
