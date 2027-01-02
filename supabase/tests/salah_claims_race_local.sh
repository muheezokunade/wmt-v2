#!/usr/bin/env bash
# SALAH-ALERTS (20270222997800): a prayer's minute as the queue runs it. 150 made-up people due at once, ten real SQL sessions
# claiming side by side, as many claims as salah_fanout asks for. Everyone is claimed in that minute, nobody twice.
#   a) one phone each: 50 runs. b) every fifth person with two phones: 30 runs for them and 40 for the rest, so the cap of 60 and then what's left.
# Local disposable database only: it commits made-up rows, and removes them.
# Usage: supabase/tests/salah_claims_race_local.sh [database url]
set -euo pipefail
db="${1:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$db" in *127.0.0.1*|*localhost*|*host=/tmp*) ;; *) echo "Local database only"; exit 2 ;; esac
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
S=5a1b0000-0000-4000-8000-000000000001
wipe() {
  run <<SQL
set session_replication_role = replica;
drop table if exists public.salah_race_claims;
delete from public.notifications where space_id = '$S';
delete from public.push_subscriptions where endpoint like 'https://push.example.test/race-%';
delete from public.memberships where space_id = '$S'; delete from public.space_settings where space_id = '$S'; delete from public.spaces where id = '$S';
delete from public.profiles where id in (select id from auth.users where email like 'salah-race-%@example.test');
delete from auth.users where email like 'salah-race-%@example.test';
SQL
}
was=$(run -c "select enabled from public.platform_flags where key = 'salah_alerts'")
back() { wipe 2> /dev/null; run -c "update public.platform_flags set enabled = '$was' where key = 'salah_alerts'"; }
trap back EXIT
[ "$(run -c "select count(*) from public.notifications where push_status in ('queued', 'sending')")" = 0 ] || { echo "Other notifications are waiting here: use a fresh database"; trap - EXIT; exit 2; }
status=0
minute() { # that many runs, ten at a time
  local each=$(( ($1 + 9) / 10 ))
  for s in 1 2 3 4 5 6 7 8 9 10; do
    for _ in $(seq "$each"); do
      echo "with c as materialized (select * from public.claim_notification_batch(5)) insert into public.salah_race_claims (people) select coalesce(array_agg(user_id), '{}') from c;"
      echo "select pg_sleep(0.05);"
    done | run > /dev/null &
  done
  wait
}
check() {
  local name="$1" two="$2" first="$3" second="$4"
  wipe 2> /dev/null
  run <<SQL
set session_replication_role = replica;
update public.platform_flags set enabled = true where key = 'salah_alerts';
create table public.salah_race_claims (people uuid[]);
insert into auth.users (id, email) select md5('salah-race-' || n)::uuid, 'salah-race-' || n || '@example.test' from generate_series(1, 150) n;
insert into public.profiles (id, first_name, time_zone, push_enabled) select md5('salah-race-' || n)::uuid, 'P' || n, 'Africa/Lagos', true from generate_series(1, 150) n
  on conflict (id) do update set push_enabled = true, time_zone = 'Africa/Lagos';
insert into public.spaces (id, slug, name) values ('$S', 'salah-race', 'Salah race, disposable');
insert into public.space_settings (space_id, salah_built_in) values ('$S', true);
insert into public.memberships (space_id, user_id, created_at) select '$S', md5('salah-race-' || n)::uuid, now() - interval '30 days' from generate_series(1, 150) n;
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
select md5('salah-race-' || n)::uuid, 'https://push.example.test/race-' || n || '-' || d, 'synthetic-key', 'synthetic-auth'
  from generate_series(1, 150) n, generate_series(1, 2) d where d = 1 or ($two > 0 and n % $two = 0);
insert into public.notifications (space_id, user_id, kind, topic, title, body, dedupe_key, send_after)
select '$S', md5('salah-race-' || n)::uuid, 'salah', 'salah', 'Asr', 'Fixture', 'salah:' || (now() at time zone 'Africa/Lagos')::date || ':asr', now() from generate_series(1, 150) n;
SQL
  [ "$(run -c "select count(*) from public.notifications n where space_id = '$S' and private.salah_may_send(n.space_id, n.user_id, split_part(n.dedupe_key, ':', 2)::date, 'asr')")" = 150 ] || { echo "not ok - $name: not everyone may be sent to"; status=1; return; }
  local asked total=0 wants="$first $second"
  for want in $wants; do
    asked=$(run -c "delete from private.salah_queue_days; select public.salah_fanout()")
    [ "$want" = any ] || [ "$asked" = "$want" ] || { echo "not ok - $name: asked for $asked runs, wanted $want"; status=1; }
    minute "$asked"
  done
  local got; got=$(run -c "select count(distinct p) || ' ' || count(*) from public.salah_race_claims, unnest(people) p")
  local left; left=$(run -c "select count(*) from public.notifications where space_id = '$S' and push_status = 'queued'")
  if [ "$got" = "150 150" ] && [ "$left" = 0 ]; then echo "ok - $name: 150 people, nobody twice, nobody left"; else echo "not ok - $name: claimed (people, claims) $got, still waiting $left"; status=1; fi
}
check "one phone each, one minute" 0 50 ""
check "every fifth with two phones, two minutes" 5 60 any
exit $status
