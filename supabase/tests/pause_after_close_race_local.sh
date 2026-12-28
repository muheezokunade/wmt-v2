#!/usr/bin/env bash
# PAUSE-AFTER-CLOSE (20270222998700, Reviewer #830 28 Dec 07:23): an admin pauses a member while the close of that same day
# is running, in two real sessions. The close holds the member's day (private.lock_member_day) and writes "missed"; the
# pause waits for it, then closes the day again: it ends paused, streak kept, nothing owed. Also the other order: the pause
# first, the close after (the day closes paused). Local disposable database only: commits synthetic rows with fresh ids;
# no remote parameter, app request, real identity or connector.
set -uo pipefail
db=${PAC_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
tries=${PAC_TRIES:-3}; bad=0
for i in $(seq 1 "$tries"); do
  for order in close-first pause-first; do
    r=$(openssl rand -hex 4); sp="$r-0000-4000-8000-000000000001"; M="$r-0000-4000-8000-0000000000a1"; A="$r-0000-4000-8000-0000000000a2"
    run -1 >/dev/null <<SQL
insert into auth.users (id, email) values ('$M', 'pac-$r-m@example.test'), ('$A', 'pac-$r-a@example.test');
update public.profiles set time_zone = 'UTC', first_name = 'Member' where id = '$M';
update public.profiles set time_zone = 'UTC', first_name = 'Admin' where id = '$A';
insert into public.spaces (id, slug, name) values ('$sp', 'pac-$r', 'PAUSE-AFTER-CLOSE, disposable');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone) values ('$sp', 'UTC', true)
  on conflict (space_id) do update set default_time_zone = 'UTC';
insert into public.memberships (space_id, user_id, role, created_at) values ('$sp', '$M', 'member', '2030-01-01'), ('$sp', '$A', 'admin', '2030-01-01');
insert into public.onboarding (space_id, user_id, step, completed_at) values ('$sp', '$M', 6, '2030-01-01');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
  values ('$r-0000-4000-8000-0000000000b1', '$sp', '$M', '2030-01-01', 'health', 'Goal', 30, 'days');
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, schedule, anchor, amount, effective_from)
  values ('$r-0000-4000-8000-0000000000c1', '$sp', '$M', '$r-0000-4000-8000-0000000000b1', '$r-0000-4000-8000-0000000000c1', 'Walk', 'daily', 'any_time', 1, '2030-01-02');
SQL
    close_day() { # $1 hold seconds
      run <<SQL >/dev/null
begin;
select set_config('wmt.test_now', '2030-01-09 23:00:30+00', true) is null;
select private.close_member_day('$sp', '$M', '2030-01-09') is null;
select pg_sleep($1);
commit;
SQL
    }
    pause() {
      run <<SQL >/dev/null
begin;
select set_config('wmt.test_now', '2030-01-09 23:00:31+00', true) is null;
select set_config('request.jwt.claims', json_build_object('sub', '$A', 'role', 'authenticated', 'aal', 'aal2')::text, true) is null;
set local role authenticated;
select public.admin_create_pause('$sp', '$M', '2030-01-09', '2030-01-10', true, '{}', 'A made-up emergency for the race test.') is null;
commit;
SQL
    }
    if [ "$order" = close-first ]; then close_day 2 & sleep 0.5; pause; wait
    else pause; close_day 0; fi
    got=$(run -c "select r.status || '/' || (select count(*) from public.miss_items i where i.member_id = '$M' and i.day = '2030-01-09' and i.status <> 'void')
                    from public.day_results r where r.user_id = '$M' and r.day = '2030-01-09'")
    if [ "$got" = "paused/0" ]; then echo "ok - $order try $i: paused, nothing owed"; else echo "not ok - $order try $i: $got"; bad=$((bad + 1)); fi
  done
done
[ "$bad" -eq 0 ]
