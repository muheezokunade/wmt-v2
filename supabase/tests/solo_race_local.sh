#!/usr/bin/env bash
# SOLO (860000; Reviewer, #830 07:57): two admins pair the same member at the same moment, in two real SQL sessions. The first
# holds its transaction open for 3 s. One current buddy each, always: the second is refused (pair_changed), never a second pair.
#   a) pair_buddies (across families) against set_buddy_pair (inside a family): two different functions, one lock.
#   b) pair_buddies against pair_buddies.
# Local disposable database only: it commits made-up rows. Usage: supabase/tests/solo_race_local.sh [database url]
set -euo pipefail
db="${1:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$db" in *127.0.0.1*|*localhost*) ;; *) echo "Local database only"; exit 2 ;; esac
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
u() { printf '86100000-0000-4000-8000-%012d' "$1"; }
S=$(u 900); F=$(u 902); A=$(u 1); B1=$(u 21); B2=$(u 22); B3=$(u 23); S1=$(u 31)
run <<SQL
set session_replication_role = replica;
insert into auth.users (id, email) values ('$A','race-1@example.test'),('$B1','race-21@example.test'),('$B2','race-22@example.test'),('$B3','race-23@example.test'),('$S1','race-31@example.test') on conflict do nothing;
insert into public.spaces (id, slug, name) values ('$S', 'solo-race', 'SOLO race, disposable') on conflict do nothing;
insert into public.space_settings (space_id) values ('$S') on conflict do nothing;
insert into public.profiles (id, first_name, gender, time_zone) values ('$A','Owner','brother','Africa/Lagos'),('$B1','Bisi','sister','Africa/Lagos'),
  ('$B2','Bola','sister','Africa/Lagos'),('$B3','Bimpe','sister','Africa/Lagos'),('$S1','Sade','sister','Africa/Lagos')
  on conflict (id) do update set gender = excluded.gender, first_name = excluded.first_name;
insert into public.memberships (space_id, user_id, role, status) values ('$S','$A','owner','active'),('$S','$B1','member','active'),('$S','$B2','member','active'),
  ('$S','$B3','member','active'),('$S','$S1','member','active') on conflict do nothing;
update public.memberships set solo_since = '2026-12-01' where space_id = '$S' and user_id = '$S1';
insert into public.buddy_families (id, space_id, name) values ('$F', '$S', 'F2') on conflict do nothing;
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
echo "1..$k"
clear
run -c "set session_replication_role = replica; delete from public.buddy_family_members where space_id = '$S'; delete from public.buddy_families where space_id = '$S'; delete from public.memberships where space_id = '$S'; delete from public.space_settings where space_id = '$S'; delete from public.spaces where id = '$S';"
exit $status
