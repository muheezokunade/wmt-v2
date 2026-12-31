#!/usr/bin/env bash
# END-PAUSE: ending a pause under load (plan, 27 Dec). Two races, each run several times:
#   1. two admins end the same pause at once: one ends it, the other is told there's nothing to end, and the fee moves once;
#   2. an admin ends it while the member's day is closing: that day closes as paused either way (today stays paused).
# Local disposable database only: commits made-up rows with fresh ids each run; no remote, no real identity.
set -uo pipefail
db=${EP_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
tries=${EP_TRIES:-5}
bad1=0; bad2=0
for i in $(seq 1 "$tries"); do
  r=$(openssl rand -hex 4); sp="$r-0000-4000-8000-000000000001"; A="$r-0000-4000-8000-0000000000a1"
  O1="$r-0000-4000-8000-0000000000b1"; O2="$r-0000-4000-8000-0000000000b2"; S="$r-0000-4000-8000-0000000000c1"; P="$r-0000-4000-8000-0000000000d1"
  run -1 >/dev/null <<SQL
insert into auth.users (id, email) values ('$A', 'ep-a-$r@example.test'), ('$O1', 'ep-o1-$r@example.test'), ('$O2', 'ep-o2-$r@example.test');
insert into public.spaces (id, slug, name) values ('$sp', 'ep-race-$r', 'End pause race, disposable');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone) values ('$sp', 'UTC', false)
  on conflict (space_id) do update set default_time_zone = 'UTC', use_member_time_zone = false;
insert into public.memberships (space_id, user_id, created_at, role) values
  ('$sp', '$A', '2027-03-01', 'member'), ('$sp', '$O1', '2027-03-01', 'admin'), ('$sp', '$O2', '2027-03-01', 'admin');
insert into public.member_plans (id, space_id, name, amount_kobo) values ('$P', '$sp', 'Monthly', 500000);
insert into public.subscriptions (id, space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
values ('$S', '$sp', '$A', '$P', 'active', '2027-03-09 10:00+00', '2027-04-09 10:00+00', '2027-04-09 10:00+00');
select set_config('wmt.test_now', '2027-03-12 08:00+00', true) is null;
select set_config('request.jwt.claims', '{"sub":"$O1","role":"authenticated"}', true) is null;
select set_config('wmt.days_away', 'on', true) is null;  -- PAUSE-FEE: a pause from before the start date, which had moved the fee date
set local role authenticated;
select public.admin_create_pause('$sp', '$A', '2027-03-12', '2027-03-18', true, '{}', 'Raised on WhatsApp: a family emergency.') is null;
SQL
  req=$(run -c "select id from public.pause_requests where user_id = '$A'")
  as() { echo "begin; select set_config('wmt.test_now', '2027-03-14 21:30+00', true) is null; select set_config('request.jwt.claims', '{\"sub\":\"$1\",\"role\":\"authenticated\"}', true) is null; set local role authenticated; select public.admin_end_pause('$req', false, 'Raised on WhatsApp: back sooner.') is null; commit;"; }
  o1=$(mktemp); o2=$(mktemp)
  if [ $((i % 2)) -eq 1 ]; then
    # 1. Two admins at once.
    run -c "$(as "$O1")" > "$o1" 2>&1 & p1=$!
    run -c "$(as "$O2")" > "$o2" 2>&1 & p2=$!
    wait $p1; wait $p2
    fee=$(run -c "select next_charge_at::date from public.subscriptions where id = '$S'")
    refused=$(cat "$o1" "$o2" | grep -c not_running)
    ends=$(run -c "select count(*) from public.audit_log where target_id = '$req' and action = 'pause.ended_by_admin'")
    echo "# run $i, race 1: fee $fee, refused $refused, ended $ends"
    if [ "$fee" != 2027-04-12 ] || [ "$refused" != 1 ] || [ "$ends" != 1 ]; then bad1=$((bad1+1)); cat "$o1" "$o2" | head -4; fi
  else
    # 2. An end while the member's day (the 14th) closes.
    run -c "$(as "$O1")" > "$o1" 2>&1 & p1=$!
    run -c "begin; select set_config('wmt.test_now', '2027-03-14 23:30+00', true) is null; select private.close_member_day('$sp', '$A', '2027-03-14') is null; commit;" > "$o2" 2>&1 & p2=$!
    wait $p1; wait $p2
    day=$(run -c "select status from public.day_results where user_id = '$A' and day = '2027-03-14'")
    fee=$(run -c "select next_charge_at::date from public.subscriptions where id = '$S'")
    echo "# run $i, race 2: the 14th $day, fee $fee"
    if [ "$day" != paused ] || [ "$fee" != 2027-04-12 ]; then bad2=$((bad2+1)); cat "$o1" "$o2" | head -4; fi
  fi
  rm -f "$o1" "$o2"
done
echo "1..2"
if [ $bad1 -eq 0 ]; then echo "ok 1 - END-PAUSE: two admins ending the same pause at once: it ends once and the fee moves once"
else echo "not ok 1 - END-PAUSE: $bad1 runs ended a pause twice or moved the fee twice"; fi
if [ $bad2 -eq 0 ]; then echo "ok 2 - END-PAUSE: an end while the member's day closes: that day is paused either way"
else echo "not ok 2 - END-PAUSE: $bad2 runs closed the member's last paused day as something else"; fi
[ $((bad1 + bad2)) -eq 0 ]
