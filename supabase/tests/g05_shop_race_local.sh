#!/usr/bin/env bash
# G-05: the coin shop with two real sessions at once. (1) Two members ask for the last one of a reward. (2) One
# member asks for two different rewards from two devices, with coins for both. Each time exactly one goes through,
# stock and coins never go below zero, and the two never deadlock. Local disposable database only: synthetic rows
# with fresh ids. The shop's platform switch is turned on for the run and put back after.
set -uo pipefail
db=${G05_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
tries=${G05_TRIES:-3}
was=$(run -c "select enabled from public.platform_flags where key = 'coin_shop'") || exit 2
trap 'run -c "update public.platform_flags set enabled = '"'$was'"' where key = '"'coin_shop'"'" >/dev/null' EXIT
run -c "update public.platform_flags set enabled = true where key = 'coin_shop'"
echo "1..2"; failed=0

# two <label> <sql one> <uid one> <sql two> <uid two>: session one holds its transaction open until two is waiting on it.
two() {
  local tag="g05-$(openssl rand -hex 4)" o2; o=$(mktemp); o2=$(mktemp)
  claims() { echo "select set_config('request.jwt.claims', json_build_object('sub', '$1', 'role', 'authenticated')::text, false) is null;"; }
  { echo "begin; select set_config('application_name', '$tag', true) is null;"; claims "$2"; echo "select 'done: ' || ($1 is not null); select pg_sleep(1.5); commit;"; } | run > "$o" 2>&1 &
  local p=$!
  for _ in $(seq 1 80); do [ "$(run -c "select exists(select from pg_stat_activity where application_name = '$tag' and wait_event = 'PgSleep')")" = t ] && break; sleep .05; done
  { echo "select set_config('application_name', '$tag-two', false) is null;"; claims "$4"; echo "select 'done: ' || ($3 is not null);"; } | run > "$o2" 2>&1 &
  local q=$!
  for _ in $(seq 1 25); do [ "$(run -c "select exists(select from pg_stat_activity where application_name = '$tag-two' and wait_event_type = 'Lock')")" = t ] && { met=$((met+1)); break; }; sleep .05; done
  wait $p $q
  said=$(grep -h -oE 'done: [a-z]+|ERROR:.*' "$o" "$o2" | tr '\n' ' ')
}
setup() {   # setup <coins> <stock>
  r=$(openssl rand -hex 4); sp="$r-0000-4000-8000-000000000001"; A="$r-0000-4000-8000-0000000000a1"; B="$r-0000-4000-8000-0000000000b1"; X="$r-0000-4000-8000-0000000000c1"; Y="$r-0000-4000-8000-0000000000c2"
  run -1 >/dev/null <<SQL || { echo "not ok 1 - G-05: setup failed"; exit 2; }
insert into auth.users (id, email) values ('$A', 'g05-a-$r@example.test'), ('$B', 'g05-b-$r@example.test');
insert into public.spaces (id, slug, name) values ('$sp', 'g05-$r', 'G05, disposable');
insert into public.space_settings (space_id) values ('$sp');
insert into public.memberships (space_id, user_id) values ('$sp', '$A'), ('$sp', '$B');
insert into public.coin_ledger (space_id, user_id, amount, reason, key) select '$sp', u, $1, 'Test coins', 'g05:' || u from unnest(array['$A', '$B']::uuid[]) u;
insert into public.shop_rewards (id, space_id, name, coins, stock, physical, shown) values ('$X', '$sp', 'Sample one', 100, $2, false, true), ('$Y', '$sp', 'Sample two', 100, $2, false, true);
SQL
}
state() { run -c "select (select count(*) from public.shop_redemptions where space_id = '$sp') || ' redeemed, stock ' || (select string_agg(stock::text, '+' order by name) from public.shop_rewards where space_id = '$sp') || ', coins ' || (select string_agg(coins::text, '+' order by user_id) from public.member_stats where space_id = '$sp')"; }
check() { if [ "$2" -eq 0 ] && [ "$met" -eq "$tries" ]; then echo "ok $1 - $3 ($tries of $tries runs)"; else echo "not ok $1 - $3 (wrong in $2, the sessions met in $met of $tries)"; failed=1; fi; }

bad=0; met=0
for _ in $(seq 1 "$tries"); do setup 100 1
  two "public.redeem_reward('$X', 100)" "$A" "public.redeem_reward('$X', 100)" "$B"; s=$(state); echo "# last one: $said- $s"
  [[ "$s" == "1 redeemed, stock 0+1, coins 0+100" && "$said" == *sold_out* ]] || bad=$((bad+1)); done
check 1 $bad "G-05: two members ask for the last one at once: one gets it, the other is told it's sold out and keeps her coins"
bad=0; met=0
for _ in $(seq 1 "$tries"); do setup 200 5
  two "public.redeem_reward('$X', 100)" "$A" "public.redeem_reward('$Y', 100)" "$A"; s=$(state); echo "# two devices: $said- $s"
  [[ "$s" == "1 redeemed, stock 4+5, coins 100+200" && "$said" == *one_a_month* ]] || bad=$((bad+1)); done
check 2 $bad "G-05: one member asks for two rewards at once: one goes through, the other is refused (one a month)"
exit $failed
