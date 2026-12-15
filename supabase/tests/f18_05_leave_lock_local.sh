#!/usr/bin/env bash
# F18-05: two leave bookings at once with one leave day left, in two real sessions.
# On main's schema both go in (exit 1); with the F18-05 migration one is booked and the other is
# refused with no_leave_left. Local disposable database only: commits synthetic rows with fresh
# ids; no remote parameter, app request, real identity or connector.
set -uo pipefail
db=${F18_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
tries=${F18_TRIES:-3}; bad=0
for i in $(seq 1 "$tries"); do
  r=$(openssl rand -hex 4); sp="$r-0000-4000-8000-000000000001"; A="$r-0000-4000-8000-0000000000a1"
  run -1 >/dev/null <<SQL
insert into auth.users (id, email) values ('$A', 'f18-05-$r-a@example.test');
update public.profiles set time_zone = 'UTC' where id = '$A';
insert into public.spaces (id, slug, name) values ('$sp', 'f18-05-$r', 'F18-05, disposable');
insert into public.space_settings (space_id, leave_credits_per_month, leave_credits_max) values ('$sp', 1, 1)
  on conflict (space_id) do update set leave_credits_per_month = 1, leave_credits_max = 1;
insert into public.memberships (space_id, user_id, created_at) values ('$sp', '$A', '2030-01-01');
SQL
  book() { # $1 day, $2 hold seconds
    run <<SQL
begin;
select set_config('application_name', 'f18-05-$r-$1', true) is null;
select set_config('wmt.test_now', '2030-01-11 09:00+00', true) is null;
select set_config('request.jwt.claims', json_build_object('sub', '$A', 'role', 'authenticated')::text, true) is null;
set local role authenticated;
select 'booked, left: ' || public.book_leave('$sp', '$1');
select pg_sleep($2);
commit;
SQL
  }
  o=$(mktemp); book 2030-01-20 3 > "$o" 2>&1 & p=$!
  for j in $(seq 1 80); do
    [ "$(run -c "select exists(select from pg_stat_activity where application_name = 'f18-05-$r-2030-01-20' and wait_event = 'PgSleep')")" = t ] && break
    sleep .1
  done
  two=$(book 2030-01-21 0 2>&1); wait $p
  booked=$(run -c "select count(*) from public.leave_days where space_id = '$sp' and user_id = '$A' and status = 'booked'")
  echo "# run $i: first: $(grep -oE 'booked, left: [0-9]+|ERROR:.*' "$o" | head -1); second: $(grep -oE 'booked, left: [0-9]+|ERROR:.*' <<<"$two" | head -1); booked days: $booked of 1"
  if [ "$booked" != 1 ] || ! grep -q no_leave_left <<<"$two"; then bad=$((bad+1)); fi
done
echo "1..1"
if [ $bad -eq 0 ]; then echo "ok 1 - F18-05: two leave bookings at once with one day left: one booked, the other refused (no_leave_left), in $tries of $tries runs"
else echo "not ok 1 - F18-05: in $bad of $tries runs both bookings went in on an allowance of one"; exit 1; fi
