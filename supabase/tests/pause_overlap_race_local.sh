#!/usr/bin/env bash
# PAUSE-OVERLAP: the same member paused twice at once, in two real sessions.
# On main's schema both go in: two admins' pauses move her next charge twice, and two requests of hers wait and stop
# each other being approved (exit 1). With the migration the second is refused with overlaps_pause.
# Local disposable database only: commits synthetic rows with fresh ids; no remote parameter, app request,
# real identity or connector.
set -uo pipefail
db=${RACES_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
tries=${RACE_TRIES:-3}; bad=(0 0 0)
for i in $(seq 1 "$tries"); do
  r=$(openssl rand -hex 4); sp="$r-0000-4000-8000-000000000001"; M="$r-0000-4000-8000-0000000000a1"; O="$r-0000-4000-8000-0000000000a2"
  run -1 >/dev/null <<SQL
insert into auth.users (id, email) values ('$M', 'pause-ov-$r-m@example.test'), ('$O', 'pause-ov-$r-o@example.test');
update public.profiles set time_zone = 'UTC' where id in ('$M', '$O');
insert into public.spaces (id, slug, name) values ('$sp', 'pause-ov-$r', 'PAUSE-OVERLAP, disposable');
insert into public.memberships (space_id, user_id, role, created_at) values ('$sp', '$M', 'member', '2030-01-01'), ('$sp', '$O', 'owner', '2030-01-01');
insert into public.member_plans (id, space_id, name, amount_kobo) values ('$r-0000-4000-8000-0000000000b1', '$sp', 'Monthly', 500000);
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
values ('$sp', '$M', '$r-0000-4000-8000-0000000000b1', 'active', '2030-01-01 00:00+00', '2030-02-01 00:00+00', '2030-02-01 00:00+00');
SQL
  call() { # $1 session name, $2 who, $3 SQL expression, $4 hold seconds
    run <<SQL
begin;
select set_config('application_name', 'pov-$r-$1', true) is null;
select set_config('wmt.test_now', '2030-01-11 09:00+00', true) is null;
select set_config('request.jwt.claims', json_build_object('sub', '$2', 'role', 'authenticated', 'aal', 'aal2')::text, true) is null;
set local role authenticated;
select 'done: ' || coalesce(($3)::text, '');
select pg_sleep($4);
commit;
SQL
  }
  both() { # $1 name, $2 who and $3 what first, $4 who and $5 what while the first is still open
    o=$(mktemp); call "$1" "$2" "$3" 1.5 > "$o" 2>&1 & p=$!
    for _ in $(seq 1 80); do
      [ "$(run -c "select exists(select from pg_stat_activity where application_name = 'pov-$r-$1' and wait_event = 'PgSleep')")" = t ] && break
      sleep .1
    done
    two=$(call "$1-2" "$4" "$5" 0 2>&1); wait $p; one=$(cat "$o"); rm -f "$o"
  }
  said() { grep -oE 'done|ERROR:.*' <<<"$1" | head -1; }
  why='Travelling for a family emergency.'

  # Two admins (or two taps) pause her for the same week.
  pause="public.admin_create_pause('$sp', '$M', '2030-01-12', '2030-01-18', true, '{}', '$why')"
  both admin "$O" "$pause" "$O" "$pause"
  rows=$(run -c "select count(*) from public.pauses where user_id = '$M' and cancelled_at is null")
  moved=$(run -c "select (next_charge_at at time zone 'UTC')::date - date '2030-02-01' from public.subscriptions where user_id = '$M'")
  # PAUSE-FEE: a pause made before the start date moves it once, by its 7 days; from that date on, not at all.
  due=$(run -c "select case when (now() at time zone 'Africa/Lagos')::date < private.pause_fee_rule_from() then 7 else 0 end")
  echo "# run $i: admins: $(said "$one") / $(said "$two"); pauses: $rows of 1; her next charge moved $moved of $due days"
  if [ "$rows" != 1 ] || [ "$moved" != "$due" ] || ! grep -q overlaps_pause <<<"$two"; then bad[0]=$((bad[0]+1)); fi

  # She sends the same request twice.
  ask="public.request_pause('$sp', '2030-01-20', '2030-01-22', true, '{}', '$why')"
  both ask "$M" "$ask" "$M" "$ask"
  rows=$(run -c "select count(*) from public.pause_requests where user_id = '$M' and status = 'waiting'")
  echo "# run $i: requests: $(said "$one") / $(said "$two"); waiting: $rows of 1"
  if [ "$rows" != 1 ] || ! grep -q overlaps_pause <<<"$two"; then bad[1]=$((bad[1]+1)); fi

  # She asks for days that touch the ones an admin is pausing at that moment.
  both mixed "$O" "public.admin_create_pause('$sp', '$M', '2030-02-10', '2030-02-12', true, '{}', '$why')" \
             "$M" "public.request_pause('$sp', '2030-02-12', '2030-02-14', true, '{}', '$why')"
  rows=$(run -c "select count(*) from public.pause_requests where user_id = '$M' and status in ('waiting', 'approved') and start_day >= '2030-02-10'")
  echo "# run $i: an admin's pause / her request: $(said "$one") / $(said "$two"); live: $rows of 1"
  if [ "$rows" != 1 ] || ! grep -q overlaps_pause <<<"$two"; then bad[2]=$((bad[2]+1)); fi
done
echo "1..3"; rc=0
say() { if [ "${bad[$1]}" -eq 0 ]; then echo "ok $(($1+1)) - PAUSE-OVERLAP: $2, in $tries of $tries runs"; else echo "not ok $(($1+1)) - PAUSE-OVERLAP: $2: failed in ${bad[$1]} of $tries runs"; rc=1; fi; }
say 0 "two admin pauses at once: one pause, and her next charge moves once or not at all, as the start date says"
say 1 "two requests at once: one waits, the other is refused"
say 2 "a request during an admin's overlapping pause is refused"
exit $rc
