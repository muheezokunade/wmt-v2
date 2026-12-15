#!/usr/bin/env bash
# F-03 keeps A-01: the same two-session race as supabase/tests/a01_day_close_race_local.sh, but session
# one closes the day the way the scheduled job does after F-03, through private.day_close_queue and
# private.process_day_close_batch, and holds its transaction open while the member's phone syncs the
# 8th tick (ticked before the cutoff) through the real public.set_task_done.
# With #361's per-member lock the sync waits, re-scores, and the day ends perfect 8/8 with one award.
# Without it (F-03 on a base before #361) the day ends missed 7/8 with no award.
# Local disposable database only: it commits synthetic rows. No remote parameter, app request, real
# identity, or connector.
set -euo pipefail
db='postgresql://postgres:postgres@127.0.0.1:54322/postgres'
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }

suffix=$(date +%s%N | tail -c 8)  # 7 digits
space="f0310000-0000-4000-8000-0000${suffix}0"
member="f0310000-0000-4000-8000-0000${suffix}1"
goal="f0310000-0000-4000-8000-0000${suffix}2"
day='2027-03-16'

run <<SQL
begin;
insert into auth.users (id, email) values ('$member', 'f03-race-$suffix@example.test');
insert into public.spaces (id, slug, name) values ('$space', 'f03-race-$suffix', 'F-03 race, disposable');
insert into public.memberships (space_id, user_id, created_at) values ('$space', '$member', '2027-03-16 09:00+00');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
values ('$goal', '$space', '$member', '2027-03-01', 'health', 'F-03 race goal', 10, 'times');
-- Eight tasks on the day; the 8th is a must.
insert into public.tasks (id, space_id, owner_id, goal_id, title, must, effective_from)
select ('f0310000-0000-4000-8000-000${suffix}a' || n)::uuid, '$space', '$member', '$goal', 'F-03 task ' || n, n = 8, '$day'
  from generate_series(1, 8) n;
-- Seven of them done before the cutoff (the setup runs an hour before it).
select set_config('wmt.test_now', (private.lock_at('$space', '$member', '$day') - interval '1 hour')::text, true) as ignored \gset
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select '$space', ('f0310000-0000-4000-8000-000${suffix}a' || n)::uuid, '$member', '$day', true,
       private.lock_at('$space', '$member', '$day') - interval '2 hours', gen_random_uuid()
  from generate_series(1, 7) n;
commit;
SQL

lock_at=$(run -c "select private.lock_at('$space', '$member', '$day')")
now_after="$(run -c "select ('$lock_at'::timestamptz + interval '5 minutes')::text")"
ticked="$(run -c "select ('$lock_at'::timestamptz - interval '1 minute')::text")"
task8="f0310000-0000-4000-8000-000${suffix}a8"

close_out=$(mktemp)
run <<SQL > "$close_out" 2>&1 &
begin;
set local statement_timeout = '20s';
select set_config('application_name', 'f03-race-close-$suffix', true) as ignored \gset
select set_config('wmt.test_now', '$now_after', true) as ignored \gset
insert into private.day_close_queue(space_id,user_id,day,lock_due) values ('$space','$member','$day','$lock_at');
select 'close scored: ' || private.process_day_close_batch('$now_after'::timestamptz, 10, '$space')::text;
select pg_sleep(4);
commit;
SQL
close_pid=$!

# The sync starts only once the close has scored the day and is holding its transaction open.
seen=
for i in $(seq 1 60); do
  if [ "$(run -c "select exists(select from pg_stat_activity where application_name='f03-race-close-$suffix' and wait_event='PgSleep')")" = t ]; then seen=1; break; fi
  sleep .1
done
if [ "$seen" != 1 ]; then echo 'not ok - F-03 keeps A-01: the queued close never held its transaction open'; cat "$close_out"; wait "$close_pid" || true; exit 1; fi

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
if [ "$close_rc" -eq 0 ] && [ "$sync_rc" -eq 0 ]; then echo 'ok 1 - F-03 keeps A-01: both sessions committed'; else echo 'not ok 1 - F-03 keeps A-01: both sessions committed'; failures=$((failures+1)); fi
case "$status" in
  'perfect 8/8') echo "ok 2 - F-03 keeps A-01: a tick synced during the close is scored (day ends perfect, 8/8)" ;;
  *) echo "not ok 2 - F-03 keeps A-01: a tick synced during the close is scored (day ends perfect, 8/8): got $status"; failures=$((failures+1)) ;;
esac
if [ "$awards" = 1 ]; then echo 'ok 3 - F-03 keeps A-01: exactly one day award'; else echo "not ok 3 - F-03 keeps A-01: exactly one day award: got $awards"; failures=$((failures+1)); fi
exit "$failures"
