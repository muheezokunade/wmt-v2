#!/usr/bin/env bash
# EXCUSED-OVERLAP: excused days started twice at once (two taps, two devices), in two real sessions.
# On main's schema both go in (exit 1); with the migration one starts and the other is refused with
# already_excused. A third session then ends them while a fourth starts again: never two at once.
# Local disposable database only: commits synthetic rows with fresh ids; no remote parameter, app request,
# real identity or connector.
set -uo pipefail
db=${RACES_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
tries=${RACE_TRIES:-3}; bad=0; bad2=0
for i in $(seq 1 "$tries"); do
  r=$(openssl rand -hex 4); A="$r-0000-4000-8000-0000000000a1"
  run -1 >/dev/null <<SQL
insert into auth.users (id, email) values ('$A', 'exc-overlap-$r@example.test');
update public.profiles set time_zone = 'UTC', gender = 'sister' where id = '$A';
SQL
  call() { # $1 session name, $2 SQL expression, $3 hold seconds
    run <<SQL
begin;
select set_config('application_name', 'exc-$r-$1', true) is null;
select set_config('wmt.test_now', '2030-01-11 09:00+00', true) is null;
select set_config('request.jwt.claims', json_build_object('sub', '$A', 'role', 'authenticated')::text, true) is null;
set local role authenticated;
select 'done: ' || coalesce(($2)::text, '');
select pg_sleep($3);
commit;
SQL
  }
  held() { # wait until session $1 holds its transaction open
    for _ in $(seq 1 80); do
      [ "$(run -c "select exists(select from pg_stat_activity where application_name = 'exc-$r-$1' and wait_event = 'PgSleep')")" = t ] && return
      sleep .1
    done
  }
  said() { grep -oE 'done: .*|ERROR:.*' <<<"$1" | head -1; }
  # Rows whose days overlap another of hers.
  overlaps() { run -c "select count(*) from public.excused_periods a join public.excused_periods b on b.user_id = a.user_id and b.id > a.id
    where a.user_id = '$A' and daterange(a.starts_on, coalesce(a.ended_early_on, a.ends_on)) && daterange(b.starts_on, coalesce(b.ended_early_on, b.ends_on))"; }

  o=$(mktemp); call one "public.start_excused('2030-01-15')" 2 > "$o" 2>&1 & p=$!
  held one
  two=$(call two "public.start_excused('2030-01-18')" 0 2>&1); wait $p
  rows=$(run -c "select count(*) from public.excused_periods where user_id = '$A'")
  echo "# run $i: first: $(said "$(cat "$o")"); second: $(said "$two"); periods: $rows of 1"
  if [ "$rows" != 1 ] || [ "$(overlaps)" != 0 ] || ! grep -q already_excused <<<"$two"; then bad=$((bad+1)); fi

  # "End now" on one device, "Start" on the other: the start waits, then goes in on its own.
  call three "public.end_excused()" 2 > "$o" 2>&1 & p=$!
  held three
  four=$(call four "public.start_excused('2030-01-14')" 0 2>&1); wait $p
  rows=$(run -c "select string_agg(starts_on || ' to ' || ends_on, ', ') from public.excused_periods where user_id = '$A'")
  echo "# run $i: end: $(said "$(cat "$o")"); start: $(said "$four"); periods: $rows"
  if [ "$rows" != '2030-01-11 to 2030-01-14' ]; then bad2=$((bad2+1)); fi
  rm -f "$o"
done
echo "1..2"; rc=0
if [ $bad -eq 0 ]; then echo "ok 1 - EXCUSED-OVERLAP: two starts at once: one period, the other refused (already_excused), in $tries of $tries runs"
else echo "not ok 1 - EXCUSED-OVERLAP: in $bad of $tries runs two starts at once left two active periods"; rc=1; fi
if [ $bad2 -eq 0 ]; then echo "ok 2 - EXCUSED-OVERLAP: a start during End now waits for it, then goes in alone, in $tries of $tries runs"
else echo "not ok 2 - EXCUSED-OVERLAP: in $bad2 of $tries runs a start during End now was refused or doubled"; rc=1; fi
exit $rc
