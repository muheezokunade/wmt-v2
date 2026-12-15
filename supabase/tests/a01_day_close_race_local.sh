#!/usr/bin/env bash
# A-01: a tick that syncs WHILE the scheduled close is scoring the same day (Reviewer, 16:45 on #27).
# Two local SQL sessions, one synthetic member with 8 tasks on one day, 7 already done and the 8th
# (a must) ticked offline before the cutoff:
#   session one  runs the real private.close_member_day after the cutoff and holds its transaction
#                open (pg_sleep), as the 11pm batch does while it works through other members;
#   session two  is the member's phone syncing the 8th tick through the real public.set_task_done,
#                with a ticked_at before the cutoff, while session one is still open.
# Without the A-01 fix the close commits "missed" (7 of 8, the must not done) and the late-arriving
# tick is never scored: the day stays missed. With it, the sync waits for the close, then re-scores,
# and the day ends "perfect" with exactly one day award.
# Local disposable database only: it commits synthetic rows. No remote parameter, app request, real
# identity, or connector.
set -euo pipefail
db='postgresql://postgres:postgres@127.0.0.1:54322/postgres'
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }

suffix=$(date +%s%N | tail -c 8)  # 7 digits
space="a0110000-0000-4000-8000-0000${suffix}0"
member="a0110000-0000-4000-8000-0000${suffix}1"
goal="a0110000-0000-4000-8000-0000${suffix}2"
day='2027-03-16'

run <<SQL
begin;
insert into auth.users (id, email) values ('$member', 'a01-race-$suffix@example.test');
insert into public.spaces (id, slug, name) values ('$space', 'a01-race-$suffix', 'A-01 race, disposable');
insert into public.memberships (space_id, user_id, created_at) values ('$space', '$member', '2027-03-16 09:00+00');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
values ('$goal', '$space', '$member', '2027-03-01', 'health', 'A-01 race goal', 10, 'times');
-- Eight tasks on the day; the 8th is a must.
insert into public.tasks (id, space_id, owner_id, goal_id, title, must, effective_from)
select ('a0110000-0000-4000-8000-000${suffix}a' || n)::uuid, '$space', '$member', '$goal', 'A-01 task ' || n, n = 8, '$day'
  from generate_series(1, 8) n;
-- Seven of them done before the cutoff (the setup runs an hour before it).
select set_config('wmt.test_now', (private.lock_at('$space', '$member', '$day') - interval '1 hour')::text, true) as ignored \gset
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select '$space', ('a0110000-0000-4000-8000-000${suffix}a' || n)::uuid, '$member', '$day', true,
       private.lock_at('$space', '$member', '$day') - interval '2 hours', gen_random_uuid()
  from generate_series(1, 7) n;
commit;
SQL

lock_at=$(run -c "select private.lock_at('$space', '$member', '$day')")
now_after="$(run -c "select ('$lock_at'::timestamptz + interval '5 minutes')::text")"
ticked="$(run -c "select ('$lock_at'::timestamptz - interval '1 minute')::text")"
task8="a0110000-0000-4000-8000-000${suffix}a8"

# A01_CLOSE=queue (F-03): session one closes the day the way the scheduled job does after F-03, through
# the day-close queue and private.process_day_close_batch, instead of calling close_member_day directly.
if [ "${A01_CLOSE:-direct}" = queue ]; then
  close_sql="insert into private.day_close_queue(space_id,user_id,day,lock_due) values ('$space','$member','$day','$lock_at');
select 'close scored: ' || private.process_day_close_batch('$now_after'::timestamptz, 10, '$space')::text;"
else
  close_sql="select 'close scored: ' || private.close_member_day('$space', '$member', '$day')::text;"
fi

close_out=$(mktemp)
run <<SQL > "$close_out" 2>&1 &
begin;
set local statement_timeout = '20s';
select set_config('application_name', 'a01-race-close-$suffix', true) as ignored \gset
select set_config('wmt.test_now', '$now_after', true) as ignored \gset
$close_sql
select pg_sleep(4);
commit;
SQL
close_pid=$!

# The sync starts only once the close has scored the day and is holding its transaction open.
seen=
for i in $(seq 1 60); do
  if [ "$(run -c "select exists(select from pg_stat_activity where application_name='a01-race-close-$suffix' and wait_event='PgSleep')")" = t ]; then seen=1; break; fi
  sleep .1
done
if [ "$seen" != 1 ]; then echo 'not ok - A-01: the close never held its transaction open'; cat "$close_out"; wait "$close_pid" || true; exit 1; fi

set +e
sync_out=$(run <<SQL 2>&1
begin;
set local statement_timeout = '20s';
select set_config('wmt.test_now', '$now_after', true) as ignored \gset
select set_config('request.jwt.claims', json_build_object('sub', '$member', 'role', 'authenticated')::text, true) as ignored \gset
set local role authenticated;
select 'sync: ' || public.set_task_done('$task8', '$day', true, gen_random_uuid(), '$ticked'::timestamptz)::text;
commit;
SQL
)
sync_rc=$?
wait "$close_pid"; close_rc=$?
set -e

echo "# close (session one): exit $close_rc, $(grep -E '^close scored|ERROR' "$close_out" | tr '\n' ' ')"
echo "# sync (session two): exit $sync_rc, $(grep -E '^sync|ERROR' <<<"$sync_out" | tr '\n' ' ')"
status=$(run -c "select status::text || ' ' || tasks_done || '/' || tasks_total from public.day_results where space_id='$space' and user_id='$member' and day='$day'")
awards=$(run -c "select count(*) from public.coin_ledger where space_id='$space' and user_id='$member' and key='day:$day' and amount <> 0")
echo "# day result after both committed: $status; day coin awards: $awards"

failures=0
if [ "$close_rc" -eq 0 ] && [ "$sync_rc" -eq 0 ]; then echo 'ok 1 - A-01: both sessions committed'; else echo 'not ok 1 - A-01: both sessions committed'; failures=$((failures+1)); fi
case "$status" in
  'perfect 8/8') echo "ok 2 - A-01: a tick synced during the close is scored (day ends perfect, 8/8)" ;;
  *) echo "not ok 2 - A-01: a tick synced during the close is scored (day ends perfect, 8/8): got $status"; failures=$((failures+1)) ;;
esac
if [ "$awards" = 1 ]; then echo 'ok 3 - A-01: exactly one day award'; else echo "not ok 3 - A-01: exactly one day award: got $awards"; failures=$((failures+1)); fi
exit "$failures"
