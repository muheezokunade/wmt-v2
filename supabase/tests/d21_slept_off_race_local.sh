#!/usr/bin/env bash
# D-21: two "I slept off" taps at once, in two real sessions: the same missed day twice, and two
# missed days of the same month. Each time one use goes in and the other is refused with
# slept_off_used, so a member gets one use a month however fast they tap. Local disposable database
# only: commits synthetic rows with fresh ids; no remote parameter, app request, real identity or
# connector.
set -uo pipefail
db=${D21_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
tries=${D21_TRIES:-3}; bad=0
for i in $(seq 1 "$tries"); do
  for case in same-day two-days; do
    r=$(openssl rand -hex 4); sp="$r-0000-4000-8000-000000000001"; A="$r-0000-4000-8000-0000000000a1"
    run -1 >/dev/null <<SQL
insert into auth.users (id, email) values ('$A', 'd21-$r-a@example.test');
update public.profiles set time_zone = 'UTC' where id = '$A';
insert into public.spaces (id, slug, name) values ('$sp', 'd21-$r', 'D-21, disposable');
insert into public.space_settings (space_id, slept_off) values ('$sp', true)
  on conflict (space_id) do update set slept_off = true;
insert into public.memberships (space_id, user_id, created_at) values ('$sp', '$A', '2030-01-01');
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, blocked) values
  ('$sp', '$A', '2030-01-08', 'missed', 2, 0, 0, false, false),
  ('$sp', '$A', '2030-01-09', 'missed', 2, 0, 0, false, false);
SQL
    tap() { # $1 day, $2 hold seconds, $3 name
      run <<SQL
begin;
select set_config('application_name', 'd21-$r-$3', true) is null;
select set_config('wmt.test_now', '2030-01-10 09:00+00', true) is null;
select set_config('request.jwt.claims', json_build_object('sub', '$A', 'role', 'authenticated')::text, true) is null;
set local role authenticated;
select 'used: ' || (public.use_slept_off('$sp', '$1') ->> 'day');
select pg_sleep($2);
commit;
SQL
    }
    second=2030-01-08; [ "$case" = two-days ] && second=2030-01-09
    o=$(mktemp); tap 2030-01-08 3 first > "$o" 2>&1 & p=$!
    for j in $(seq 1 80); do
      [ "$(run -c "select exists(select from pg_stat_activity where application_name = 'd21-$r-first' and wait_event = 'PgSleep')")" = t ] && break
      sleep .1
    done
    two=$(tap "$second" 0 second 2>&1); wait $p
    uses=$(run -c "select count(*) from public.slept_off_uses where space_id = '$sp' and user_id = '$A'")
    echo "# run $i, $case: first: $(grep -oE 'used: [0-9-]+|ERROR:.*' "$o" | head -1); second: $(grep -oE 'used: [0-9-]+|ERROR:.*' <<<"$two" | head -1); uses: $uses of 1"
    if [ "$uses" != 1 ] || ! grep -q slept_off_used <<<"$two"; then bad=$((bad+1)); fi
    rm -f "$o"
  done
done
echo "1..1"
if [ $bad -eq 0 ]; then echo "ok 1 - D-21: two I slept off taps at once (same day, and two days of one month): one use, the other refused (slept_off_used), in $tries of $tries runs"
else echo "not ok 1 - D-21: in $bad of $((tries * 2)) runs the taps did not give exactly one use"; exit 1; fi
