#!/usr/bin/env bash
# PRAYERS-APART (Reviewer, #830 27 Dec 17:21, point 7): a prayer tick arriving while the close is scoring the same day.
# Two local SQL sessions, one synthetic member in a Space whose prayers stand apart from the day: three own actions and
# four prayers done before the lock, Isha ticked offline a minute before it:
#   session one  runs the real private.close_member_day after the lock and holds its transaction open (pg_sleep), as the
#                11pm batch does; on its own it would close the day missed, Isha left;
#   session two  is the phone sending the Isha tick through the real public.set_task_done, with ticked_at before the lock,
#                while session one is still open.
# The sync waits for the close, then scores the day again: it ends perfect, the prayers apart show nothing left, and there
# is exactly one day award.
# Local disposable database only: it commits synthetic rows. No remote parameter, app request, real identity, or connector.
set -euo pipefail
db='postgresql://postgres:postgres@127.0.0.1:54322/postgres'
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }

suffix=$(date +%s%N | tail -c 8)  # 7 digits
space="9a750000-0000-4000-8000-0000${suffix}0"
member="9a750000-0000-4000-8000-0000${suffix}1"
goal="9a750000-0000-4000-8000-0000${suffix}2"
day='2027-03-16'

run <<SQL
begin;
insert into auth.users (id, email) values ('$member', 'pa-race-$suffix@example.test');
insert into public.spaces (id, slug, name) values ('$space', 'pa-race-$suffix', 'PRAYERS-APART race, disposable');
insert into public.space_settings (space_id, salah_built_in, blocked_day_is_missed, miss_reflection_note, miss_buddy_note)
values ('$space', true, false, false, false);
update public.space_settings set prayers_apart_from = '$day' where space_id = '$space';
insert into public.memberships (space_id, user_id, created_at) values ('$space', '$member', '2027-03-01 09:00+00');
update public.tasks set effective_from = '2027-03-01' where space_id = '$space' and builtin is not null;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
values ('$goal', '$space', '$member', '2027-03-01', 'faith', 'Race goal', 10, 'times');
insert into public.tasks (space_id, owner_id, goal_id, title, effective_from)
select '$space', '$member', '$goal', 'Race action ' || n, '2027-03-01' from generate_series(1, 3) n;
select set_config('wmt.test_now', (private.lock_at('$space', '$member', '$day') - interval '1 hour')::text, true) as ignored \gset
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select '$space', t.id, '$member', '$day', true, private.lock_at('$space', '$member', '$day') - interval '2 hours', gen_random_uuid()
  from public.tasks t where t.space_id = '$space' and t.owner_id = '$member' and (t.builtin is null or t.builtin <> 'isha');
commit;
SQL

lock_at=$(run -c "select private.lock_at('$space', '$member', '$day')")
now_after="$(run -c "select ('$lock_at'::timestamptz + interval '5 minutes')::text")"
ticked="$(run -c "select ('$lock_at'::timestamptz - interval '1 minute')::text")"
isha=$(run -c "select id from public.tasks where space_id = '$space' and owner_id = '$member' and builtin = 'isha'")

close_out=$(mktemp)
run <<SQL > "$close_out" 2>&1 &
begin;
set local statement_timeout = '20s';
select set_config('application_name', 'pa-race-close-$suffix', true) as ignored \gset
select set_config('wmt.test_now', '$now_after', true) as ignored \gset
select 'close scored: ' || private.close_member_day('$space', '$member', '$day')::text;
select pg_sleep(4);
commit;
SQL
close_pid=$!

seen=
for i in $(seq 1 60); do
  if [ "$(run -c "select exists(select from pg_stat_activity where application_name='pa-race-close-$suffix' and wait_event='PgSleep')")" = t ]; then seen=1; break; fi
  sleep .1
done
if [ "$seen" != 1 ]; then echo 'not ok - PRAYERS-APART race: the close never held its transaction open'; cat "$close_out"; wait "$close_pid" || true; exit 1; fi

set +e
sync_out=$(run <<SQL 2>&1
begin;
set local statement_timeout = '20s';
select set_config('wmt.test_now', '$now_after', true) as ignored \gset
select set_config('request.jwt.claims', json_build_object('sub', '$member', 'role', 'authenticated')::text, true) as ignored \gset
set local role authenticated;
select 'sync: ' || public.set_task_done('$isha', '$day', true, gen_random_uuid(), '$ticked'::timestamptz)::text;
commit;
SQL
)
sync_rc=$?
wait "$close_pid"; close_rc=$?
set -e

echo "# close (session one): exit $close_rc, $(grep -E '^close scored|ERROR' "$close_out" | tr '\n' ' ')"
echo "# sync (session two): exit $sync_rc, $(grep -E '^sync|ERROR' <<<"$sync_out" | tr '\n' ' ')"
status=$(run -c "select status::text || ' ' || tasks_done || '/' || tasks_total from public.day_results where space_id='$space' and user_id='$member' and day='$day'")
prayers=$(run -c "select due || ' ' || done || ' ' || left_prayers::text from private.day_prayers where space_id='$space' and user_id='$member' and day='$day'")
awards=$(run -c "select count(*) from public.coin_ledger where space_id='$space' and user_id='$member' and key='day:$day' and amount <> 0")
echo "# after both committed: $status; prayers apart: $prayers; day coin awards: $awards"

failures=0
if [ "$close_rc" -eq 0 ] && [ "$sync_rc" -eq 0 ] && grep -q '^close scored: missed' "$close_out"; then
  echo 'ok 1 - PRAYERS-APART race: both sessions committed, the close first scored the day missed'
else echo 'not ok 1 - PRAYERS-APART race: both sessions committed, the close first scored the day missed'; failures=$((failures+1)); fi
if [ "$status" = 'perfect 3/3' ] && [ "$prayers" = '5 5 {}' ]; then
  echo 'ok 2 - PRAYERS-APART race: the Isha tick synced during the close is scored (perfect 3/3, nothing left)'
else echo "not ok 2 - PRAYERS-APART race: the Isha tick synced during the close is scored: got $status / $prayers"; failures=$((failures+1)); fi
if [ "$awards" = 1 ]; then echo 'ok 3 - PRAYERS-APART race: exactly one day award'; else echo "not ok 3 - PRAYERS-APART race: exactly one day award: got $awards"; failures=$((failures+1)); fi
exit "$failures"
