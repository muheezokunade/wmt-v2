#!/usr/bin/env bash
# F-04: verify the shared coin-spend guard under two local SQL sessions.
# This harness has no remote parameter, app request, real identity, or connector.
#
# Two parts:
#   1. the shared balance lock itself (needs the F-04 migration; skipped with --race-only)
#   2. the race through the REAL spend functions: two sessions acting as one synthetic member spend at
#      the same moment on two different things, the first holding its transaction open. Run against
#      main's schema it shows the overdraft (exit 1); with the F-04 migration the second spend is
#      refused cleanly with not_enough_coins and the balance stops at 0.
# Local disposable database only: it commits synthetic rows.
set -euo pipefail
db='postgresql://postgres:postgres@127.0.0.1:54322/postgres'
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
race_only=
[ "${1:-}" = --race-only ] && race_only=1
if [ -z "$race_only" ]; then
run <<'SQL'
insert into auth.users (id,email) values ('f0400000-0000-4000-8000-000000000001','f04-local-only@example.test');
insert into public.spaces(id,slug,name) values ('f0400000-0000-4000-8000-000000000002','f04-local-only','F04 disposable');
insert into public.memberships(space_id,user_id) values ('f0400000-0000-4000-8000-000000000002','f0400000-0000-4000-8000-000000000001');
insert into public.coin_ledger(space_id,user_id,amount,reason,key)
values ('f0400000-0000-4000-8000-000000000002','f0400000-0000-4000-8000-000000000001',120,'F04 test seed','f04-seed');
SQL

spend() {
  run -v attempt="$1" -v first="$2" <<'SQL'
begin;
set local statement_timeout='15s';
select set_config('application_name','f04-disposable-' || :'attempt',true) as ignored \gset
select private.lock_coin_balance('f0400000-0000-4000-8000-000000000002','f0400000-0000-4000-8000-000000000001') >= 100 as can_spend \gset
\if :can_spend
  insert into public.coin_ledger(space_id,user_id,amount,reason,key)
  values ('f0400000-0000-4000-8000-000000000002','f0400000-0000-4000-8000-000000000001',-100,'F04 test debit','f04-'||:'attempt');
  \echo F-04: debit accepted
\else
  \echo F-04: insufficient coins
\endif
\if :first
  select pg_sleep(4);
\endif
commit;
SQL
}
out=$(mktemp)
spend one true > "$out" &
first_pid=$!
# Verify the first transaction actually holds the balance lock before opening the second.
seen=
for i in $(seq 1 40); do
  if [ "$(run -c "select exists(select from pg_stat_activity where application_name='f04-disposable-one' and wait_event='PgSleep')")" = t ]; then seen=1; break; fi
  sleep .1
done
test "$seen" = 1
second=$(spend two false)
wait "$first_pid"
grep -Fx 'F-04: debit accepted' "$out"
test "$second" = 'F-04: insufficient coins'
echo "$second"
test "$(run -c "select m.coins=20 and (select count(*) from public.coin_ledger l where l.space_id=m.space_id and l.user_id=m.user_id and l.amount<0)=1 from public.member_stats m where m.space_id='f0400000-0000-4000-8000-000000000002' and m.user_id='f0400000-0000-4000-8000-000000000001'")" = t
echo 'F-04: exactly one debit committed and 20 coins remain'
fi


# ---------------------------------------------------------------------------------------------------
# 2. The race through the real spend functions (Reviewer, 15:15 on #290).
space='f0400000-0000-4000-8000-000000000102'
member='f0400000-0000-4000-8000-000000000101'   # the synthetic member who spends
buddy='f0400000-0000-4000-8000-000000000103'    # their buddy, whose missed day the pardon covers
item_a='f0400000-0000-4000-8000-0000000001a1'
item_b='f0400000-0000-4000-8000-0000000001b1'
item_c='f0400000-0000-4000-8000-0000000001c1'
run <<SQL
begin;
insert into auth.users (id, email) values
  ('$member', 'f04-race-member@example.test'), ('$buddy', 'f04-race-buddy@example.test'),
  ('f0400000-0000-4000-8000-000000000104', 'f04-race-panel-1@example.test'),
  ('f0400000-0000-4000-8000-000000000105', 'f04-race-panel-2@example.test'),
  ('f0400000-0000-4000-8000-000000000106', 'f04-race-panel-3@example.test');
update public.profiles set gender = 'sister' where id::text like 'f0400000-0000-4000-8000-0000000001%';
insert into public.spaces (id, slug, name) values ('$space', 'f04-race', 'F04 race, disposable');
insert into public.space_settings (space_id, standin_pardon) values ('$space', true)
  on conflict (space_id) do update set standin_pardon = true;
insert into public.memberships (space_id, user_id)
select '$space', id from auth.users where id::text like 'f0400000-0000-4000-8000-0000000001%';
insert into public.buddy_families (id, space_id, name) values ('f0400000-0000-4000-8000-000000000107', '$space', 'F04 fictional family');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
values ('$space', 'f0400000-0000-4000-8000-000000000107', '$member', '$buddy', 'buddy', '2030-01-01');
insert into public.pardon_reviewers (space_id, user_id)
select '$space', id from auth.users where id::text in
  ('f0400000-0000-4000-8000-000000000104', 'f0400000-0000-4000-8000-000000000105', 'f0400000-0000-4000-8000-000000000106');
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct)
values ('$space', '$buddy', '2030-01-03', 'missed', 4, 1, 25);
-- Three open voice-note bail-outs (100 coins each) for the member: A, B (round 1), C (round 2).
insert into public.miss_items (id, space_id, member_id, owner_id, day, kind, due_at, min_seconds)
select i::uuid, '$space', '$member', '$member', d::date, 'reflection_note', now() + interval '1 day', 300
  from (values ('$item_a', '2030-01-01'), ('$item_b', '2030-01-02'), ('$item_c', '2030-01-03')) v(i, d);
commit;
SQL

balance() { run -c "select coalesce((select coins from public.member_stats where space_id='$space' and user_id='$member'), 0)"; }
credit() { run -c "insert into public.coin_ledger (space_id, user_id, amount, reason, key) values ('$space', '$member', $1, 'F04 race seed', 'f04-race-seed-$2')" >/dev/null; }

# One session acting as the member, the way the app does. $1: name; $2: the spend; $3: hold (seconds).
as_member() {
  run -v name="$1" -v hold="$3" <<SQL
begin;
set local statement_timeout = '20s';
select set_config('application_name', 'f04-race-' || :'name', true) as ignored \gset
select set_config('wmt.test_now', '2030-01-04 09:00+00', true) as ignored \gset
select set_config('request.jwt.claims', json_build_object('sub', '$member', 'role', 'authenticated')::text, true) as ignored \gset
set local role authenticated;
select 'spent: ' || ($2)::text;
select pg_sleep(:hold);
commit;
SQL
}

failures=0
# $1: label; $2: session one's spend; $3: session two's spend; $4: the balance before.
race() {
  local label="$1" one_out two_out two_rc one_pid seen=
  one_out=$(mktemp)
  as_member "$label-one" "$2" 4 > "$one_out" 2>&1 &
  one_pid=$!
  # Session two starts only once session one has spent and is holding its transaction open.
  for i in $(seq 1 60); do
    if [ "$(run -c "select exists(select from pg_stat_activity where application_name='f04-race-$label-one' and wait_event='PgSleep')")" = t ]; then seen=1; break; fi
    sleep .1
  done
  if [ "$seen" != 1 ]; then echo "not ok - $label: session one never held its transaction"; cat "$one_out"; failures=$((failures+1)); wait "$one_pid" || true; return; fi
  set +e
  two_out=$(as_member "$label-two" "$3" 0 2>&1); two_rc=$?
  wait "$one_pid"; local one_rc=$?
  set -e
  local after; after=$(balance)
  echo "# $label: started with $4 coins"
  echo "# session one ($2): exit $one_rc, $(grep -E '^spent|ERROR' "$one_out" | tr '\n' ' ')"
  echo "# session two ($3): exit $two_rc, $(grep -E '^spent|ERROR' <<<"$two_out" | tr '\n' ' ')"
  echo "# $label: balance after both: $after"
  if [ "$one_rc" -eq 0 ] && grep -q '^spent' "$one_out" && [ "$after" -eq 0 ] && [ "$two_rc" -ne 0 ] \
     && grep -q 'ERROR:  not_enough_coins' <<<"$two_out" && ! grep -qiE 'deadlock|could not serialize|timeout' <<<"$two_out"; then
    echo "ok - $label: one spend went through, the other was refused with not_enough_coins, and the balance stopped at 0"
  else
    echo "not ok - $label: the balance ended at $after (expected 0 and a clean not_enough_coins refusal)"
    failures=$((failures+1))
  fi
}

echo "1..2"
credit 100 1
race "bail-out + bail-out" "public.bail_out_miss_item('$item_a')" "public.bail_out_miss_item('$item_b')" "$(balance)"
# Round 2 starts from 100 again, whatever round 1 left.
credit $((100 - $(balance))) 2
race "bail-out + pardon" "public.bail_out_miss_item('$item_c')" "public.request_pardon('$space', '$buddy', '2030-01-03')" "$(balance)"
exit $(( failures > 0 ))
