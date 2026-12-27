#!/usr/bin/env bash
# SYNC-LATER (#830, 27 Dec): a late tick that arrives WHILE the scheduled close is scoring a later day it blocked.
# One synthetic member, one action. Day 1 was missed (nothing ticked before the cutoff) and asks for a reflection note, due at
# 9am on day 2; day 2 was blocked by it. On day 2's cutoff:
#   session one  is the 11pm close scoring day 2 (blocked, so missed) and holding its transaction open, as the batch does;
#   session two  is the member's phone sending day 1's tick, made before day 1's cutoff, through the real set_task_done.
# The tick waits for the close (one lock per member), then scores day 1 as perfect, sees the committed day 2 it blocked, and
# puts it right. Without the wait, day 2 would stay missed with nothing left to block it.
# Local disposable database only: it commits synthetic rows. No remote parameter, app request, real identity, or connector.
set -euo pipefail
db=${RACES_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }

suffix=$(date +%s%N | tail -c 8)  # 7 digits
space="5c300000-0000-4000-8000-0000${suffix}0"
member="5c300000-0000-4000-8000-0000${suffix}1"
goal="5c300000-0000-4000-8000-0000${suffix}2"
task="5c300000-0000-4000-8000-0000${suffix}3"
day1='2027-03-16'
day2='2027-03-17'

run <<SQL
begin;
insert into auth.users (id, email) values ('$member', 'sync-later-race-$suffix@example.test');
update public.profiles set time_zone = 'Africa/Lagos' where id = '$member';
insert into public.spaces (id, slug, name) values ('$space', 'sync-later-race-$suffix', 'SYNC-LATER race, disposable');
insert into public.space_settings (space_id, miss_buddy_note, miss_pledge_kobo) values ('$space', false, null);
insert into public.memberships (space_id, user_id, created_at) values ('$space', '$member', '2027-03-15 09:00+00');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
values ('$goal', '$space', '$member', '2027-03-01', 'health', 'SYNC-LATER race goal', 10, 'times');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from) values ('$task', '$space', '$member', '$goal', 'Walk', '$day1');
-- Day 1 closes as missed, five minutes after its cutoff.
select set_config('wmt.test_now', (private.lock_at('$space', '$member', '$day1') + interval '5 minutes')::text, true) as ignored \gset
select private.close_member_day('$space', '$member', '$day1');
commit;
SQL

lock1=$(run -c "select private.lock_at('$space', '$member', '$day1')")
lock2=$(run -c "select private.lock_at('$space', '$member', '$day2')")
now_after="$(run -c "select ('$lock2'::timestamptz + interval '5 minutes')::text")"
ticked="$(run -c "select ('$lock1'::timestamptz - interval '1 hour')::text")"

close_out=$(mktemp)
run <<SQL > "$close_out" 2>&1 &
begin;
set local statement_timeout = '20s';
select set_config('application_name', 'sync-later-race-close-$suffix', true) as ignored \gset
select set_config('wmt.test_now', '$now_after', true) as ignored \gset
select 'close scored: ' || private.close_member_day('$space', '$member', '$day2')::text;
select pg_sleep(4);
commit;
SQL
close_pid=$!

seen=
for i in $(seq 1 60); do
  if [ "$(run -c "select exists(select from pg_stat_activity where application_name='sync-later-race-close-$suffix' and wait_event='PgSleep')")" = t ]; then seen=1; break; fi
  sleep .1
done
if [ "$seen" != 1 ]; then echo 'not ok - SYNC-LATER: the close never held its transaction open'; cat "$close_out"; wait "$close_pid" || true; exit 1; fi

set +e
sync_out=$(run <<SQL 2>&1
begin;
set local statement_timeout = '20s';
select set_config('wmt.test_now', '$now_after', true) as ignored \gset
select set_config('request.jwt.claims', json_build_object('sub', '$member', 'role', 'authenticated')::text, true) as ignored \gset
set local role authenticated;
select 'sync: ' || public.set_task_done('$task', '$day1', true, gen_random_uuid(), '$ticked'::timestamptz)::text;
commit;
SQL
)
sync_rc=$?
wait "$close_pid"; close_rc=$?
set -e

echo "# close (session one): exit $close_rc, $(grep -E '^close scored|ERROR' "$close_out" | tr '\n' ' ')"
echo "# sync (session two): exit $sync_rc, $(grep -E '^sync|ERROR' <<<"$sync_out" | tr '\n' ' ')"
days=$(run -c "select string_agg(day || ' ' || status::text, ', ' order by day) from public.day_results where space_id='$space' and user_id='$member'")
awards=$(run -c "select count(*) from public.coin_ledger where space_id='$space' and user_id='$member' and key='day:$day1' and amount <> 0")
echo "# days after both committed: $days; day 1 coin awards: $awards"

failures=0
if [ "$close_rc" -eq 0 ] && [ "$sync_rc" -eq 0 ]; then echo 'ok 1 - SYNC-LATER: both sessions committed'; else echo 'not ok 1 - SYNC-LATER: both sessions committed'; failures=$((failures+1)); fi
case "$days" in
  "$day1 perfect, $day2 pardoned") echo "ok 2 - SYNC-LATER: day 1 counts, and day 2, closed while the tick waited, is put right" ;;
  *) echo "not ok 2 - SYNC-LATER: day 1 counts, and day 2 is put right: got $days"; failures=$((failures+1)) ;;
esac
if [ "$awards" = 1 ]; then echo 'ok 3 - SYNC-LATER: exactly one day award for day 1'; else echo "not ok 3 - SYNC-LATER: exactly one day award for day 1: got $awards"; failures=$((failures+1)); fi
exit "$failures"
