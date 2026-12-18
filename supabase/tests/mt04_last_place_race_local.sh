#!/usr/bin/env bash
# MT-04: two people take a Space's last place at the same moment, in two real sessions. One joins and the other is
# told the Space is full. Local disposable database only: synthetic rows with fresh ids, and the switch is put back.
set -uo pipefail
db=${MT_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
tries=${MT_TRIES:-3}; bad=0
was=$(run -c "select enabled from public.platform_flags where key = 'platform_plans'")
run -c "insert into public.platform_flags (key, enabled, reason) values ('platform_plans', true, 'MT-04 race test') on conflict (key) do update set enabled = true"
for i in $(seq 1 "$tries"); do
  r=$(openssl rand -hex 4); id() { echo "$r-0000-4000-8000-0000000000$1"; }
  run -1 >/dev/null <<SQL
insert into auth.users (id, email) select ('$r-0000-4000-8000-0000000000' || x)::uuid, 'mt04-$r-' || x || '@example.test' from unnest(array['a0','a1','a2']) x;
insert into public.spaces (id, slug, name) values ('$(id 01)', 'mt04-$r', 'MT-04, disposable');
insert into public.platform_plans (key, name, amount_kobo, max_members) values ('race_$r', 'Two places', 0, 2);
insert into public.space_platform_plans (space_id, plan_key, status) values ('$(id 01)', 'race_$r', 'active');
insert into public.memberships (space_id, user_id, role) values ('$(id 01)', '$(id a0)', 'owner');
insert into public.invites (space_id, code) values ('$(id 01)', 'race1-$r'), ('$(id 01)', 'race2-$r');
SQL
  # Two invites, so the two don't simply wait on one invite's row.
  join() { # $1 user, $2 invite, $3 hold seconds, $4 name
    run <<SQL
begin;
select set_config('application_name', 'mt04-$r-$4', true) is null;
select set_config('request.jwt.claims', json_build_object('sub', '$(id "$1")', 'role', 'authenticated')::text, true) is null;
set local role authenticated;
select 'joined: ' || (public.join_space('$2-$r') is not null);
select pg_sleep($3);
commit;
SQL
  }
  o=$(mktemp); join a1 race1 2 first > "$o" 2>&1 & p=$!
  for j in $(seq 1 80); do
    [ "$(run -c "select exists(select from pg_stat_activity where application_name = 'mt04-$r-first' and wait_event = 'PgSleep')")" = t ] && break
    sleep .1
  done
  two=$(join a2 race2 0 second 2>&1); wait $p
  n=$(run -c "select count(*) from public.memberships where space_id = '$(id 01)' and status = 'active'")
  echo "# run $i: first: $(grep -oE 'joined: [a-z]+|ERROR:.*' "$o" | head -1); second: $(grep -oE 'joined: [a-z]+|ERROR:.*' <<<"$two" | head -1); members: $n of 2"
  if [ "$n" != 2 ] || ! grep -q space_full <<<"$two"; then bad=$((bad+1)); fi
  rm -f "$o"
  run -c "delete from public.spaces where id = '$(id 01)'; delete from public.platform_plans where key = 'race_$r'" 2>/dev/null
done
if [ -n "$was" ]; then run -c "update public.platform_flags set enabled = '$was' where key = 'platform_plans'"; else run -c "delete from public.platform_flags where key = 'platform_plans'"; fi
echo "1..1"
if [ $bad -eq 0 ]; then echo "ok 1 - MT-04: two people, one place: one joins, the other is told it's full, in $tries of $tries runs"
else echo "not ok 1 - MT-04: in $bad of $tries runs the last place was given twice, or nobody was refused"; exit 1; fi
