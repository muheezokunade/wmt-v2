#!/usr/bin/env bash
# F18-01: two buddies' perfect days closing at the same moment, in two real sessions.
# On main's schema one close deadlocks and is rolled back (exit 1); with the F18-01 migration both
# close and every balance equals its ledger. Local disposable database only: commits synthetic rows
# with fresh ids each run; no remote parameter, app request, real identity or connector.
set -uo pipefail
db=${F18_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
tries=${F18_TRIES:-5}
deadlocks=0; other=0
for i in $(seq 1 "$tries"); do
  r=$(openssl rand -hex 4); sp="$r-0000-4000-8000-000000000001"; A="$r-0000-4000-8000-0000000000a1"; B="$r-0000-4000-8000-0000000000b1"
  run -1 >/dev/null <<SQL
insert into auth.users (id, email) values ('$A', 'f18-01-$r-a@example.test'), ('$B', 'f18-01-$r-b@example.test');
update public.profiles set gender = 'sister', time_zone = 'UTC' where id in ('$A', '$B');
insert into public.spaces (id, slug, name) values ('$sp', 'f18-01-$r', 'F18-01, disposable');
insert into public.space_settings (space_id, miss_reflection_note, miss_buddy_note, blocked_day_is_missed) values ('$sp', false, false, false)
  on conflict (space_id) do update set miss_reflection_note = false, miss_buddy_note = false, blocked_day_is_missed = false;
insert into public.memberships (space_id, user_id, created_at) values ('$sp', '$A', '2030-01-01'), ('$sp', '$B', '2030-01-01');
insert into public.buddy_families (id, space_id, name) values ('$r-0000-4000-8000-000000000002', '$sp', 'F18-01 fictional family');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
  values ('$sp', '$r-0000-4000-8000-000000000002', '$A', '$B', 'buddy', '2030-01-01');
insert into public.coin_ledger (space_id, user_id, amount, reason, key) values ('$sp', '$A', 5, 'F18-01 seed', 'seed'), ('$sp', '$B', 5, 'F18-01 seed', 'seed');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('$r-0000-4000-8000-0000000000f1', '$sp', '$A', '2030-01-01', 'faith', 'F18-01 goal', 30, 'days'),
  ('$r-0000-4000-8000-0000000000f2', '$sp', '$B', '2030-01-01', 'faith', 'F18-01 goal', 30, 'days');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from) values
  ('$r-0000-4000-8000-0000000000e1', '$sp', '$A', '$r-0000-4000-8000-0000000000f1', 'F18-01 action', '2030-01-01'),
  ('$r-0000-4000-8000-0000000000e2', '$sp', '$B', '$r-0000-4000-8000-0000000000f2', 'F18-01 action', '2030-01-01');
select set_config('wmt.test_now', '2030-01-10 12:00+00', true) is null;
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id) values
  ('$sp', '$r-0000-4000-8000-0000000000e1', '$A', '2030-01-10', true, '2030-01-10 12:00+00', gen_random_uuid()),
  ('$sp', '$r-0000-4000-8000-0000000000e2', '$B', '2030-01-10', true, '2030-01-10 12:00+00', gen_random_uuid());
SQL
  close() { run -c "begin; select set_config('wmt.test_now', '2030-01-11 09:00+00', true) is null; select private.close_member_day('$sp', '$1', '2030-01-10'); commit;" 2>&1; }
  o1=$(mktemp); o2=$(mktemp)
  close "$A" > "$o1" & p1=$!
  close "$B" > "$o2" & p2=$!
  wait $p1; e1=$?; wait $p2; e2=$?
  closed=$(run -c "select count(*) filter (where status = 'perfect') from public.day_results where space_id = '$sp'")
  coins=$(run -c "select string_agg(coins::text, ' ' order by user_id) from public.member_stats where space_id = '$sp'")
  drift=$(run -c "select count(*) from public.member_stats m where m.space_id = '$sp'
    and m.coins <> (select sum(amount) from public.coin_ledger l where l.space_id = m.space_id and l.user_id = m.user_id)")
  echo "# run $i: closes exit $e1/$e2, perfect days closed $closed/2, balances $coins, drift $drift$(cat "$o1" "$o2" | grep -m1 -o 'deadlock detected' | sed 's/^/, /')"
  if cat "$o1" "$o2" | grep -q 'deadlock detected'; then deadlocks=$((deadlocks+1))
  elif [ $e1 -ne 0 ] || [ $e2 -ne 0 ] || [ "$closed" != 2 ] || [ "$coins" != '9 9' ] || [ "$drift" != 0 ]; then other=$((other+1)); fi
done
echo "1..1"
if [ $deadlocks -eq 0 ] && [ $other -eq 0 ]; then
  echo "ok 1 - F18-01: two buddies' days closing at the same moment both close, each +3 and +1, in $tries of $tries runs"
else
  echo "not ok 1 - F18-01: $deadlocks of $tries runs deadlocked, $other otherwise wrong"
  exit 1
fi
