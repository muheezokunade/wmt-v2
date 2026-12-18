#!/usr/bin/env bash
# AUD2-13 (re-audit 18 Dec, 1 Jan condition 6: "PLANS-01 merged, with its tests in the race suite").
# The owner records a member's bank transfer ("Mark membership paid", shown "N5,000 for 1 month") at the moment the
# member chooses a move to the 12-month plan, in two real sessions, both ways round. What is recorded must be what
# the owner was shown: either N5,000 for 1 month, or refused as "amount_changed". Never 12 months for N5,000, and
# never N50,000 recorded from a N5,000 transfer. A move she was told went through is kept for her next payment.
# Local disposable database only: synthetic rows with fresh ids; no Paystack, app request or real identity.
set -uo pipefail
db=${PLANS_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
case "$db" in *@127.0.0.1:*|*@localhost:*) ;; *) echo "Local database only"; exit 2 ;; esac
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
tries=${PLANS_TRIES:-3}
# PLANS-01's row exists, off (its migration adds it). Switch it on for the test and put it back after.
was=$(run -c "select enabled from public.platform_flags where key = 'long_plans'")
[ -n "$was" ] || { echo "Bail out! no long_plans switch row"; exit 2; }
run -c "update public.platform_flags set enabled = true where key = 'long_plans'" >/dev/null
restore() { run -c "update public.platform_flags set enabled = '$was'::boolean where key = 'long_plans'" >/dev/null; }
trap restore EXIT
# A test where every move is refused as "plans_off" would prove nothing.
[ "$(run -c "select public.feature_enabled('long_plans', null)")" = t ] || { echo "Bail out! long_plans didn't switch on"; exit 2; }

setup() {
  r=$(openssl rand -hex 4); sp="$r-0000-4000-8000-000000000001"; A="$r-0000-4000-8000-0000000000a1"; O="$r-0000-4000-8000-0000000000f1"
  monthly="$r-0000-4000-8000-000000000002"; year="$r-0000-4000-8000-000000000012"
  run -1 >/dev/null <<SQL
insert into auth.users (id, email) values ('$A', 'plans-mark-$r@example.test'), ('$O', 'plans-owner-$r@example.test');
update public.profiles set time_zone = 'UTC' where id in ('$A', '$O');
insert into public.spaces (id, slug, name) values ('$sp', 'plans-mark-$r', 'AUD2-13, disposable');
insert into public.memberships (space_id, user_id, role) values ('$sp', '$A', 'member'), ('$sp', '$O', 'owner');
insert into public.member_plans (id, space_id, name, amount_kobo) values ('$monthly', '$sp', 'Monthly', 500000);
insert into public.member_plans (id, space_id, name, amount_kobo, interval_months, active, offered)
  values ('$year', '$sp', '12 months', 5000000, 12, false, true);
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
  values ('$sp', '$A', '$monthly', 'active', now() - interval '25 days', now() + interval '5 days', now() + interval '5 days');
SQL
}
as_sql() { echo "select set_config('request.jwt.claims', json_build_object('sub', '$1', 'role', 'authenticated', 'aal', 'aal2')::text, true) is null; set local role authenticated;"; }
choose_sql() { echo "$(as_sql "$A") select 'chose ' || (public.choose_next_plan('$sp', '$year') ->> 'months');"; }
# The owner opened the form when it said N5,000 (admin_membership_due), and records with that amount.
mark_sql() { echo "$(as_sql "$O") select public.admin_mark_membership_paid('$sp', '$A', 'TRF-$r-$1', 500000); select 'recorded';"; }
wait_sleep() { for j in $(seq 1 80); do [ "$(run -c "select exists(select from pg_stat_activity where application_name = '$1' and wait_event = 'PgSleep')")" = t ] && return; sleep .1; done; }
check() {
  local chose=$1
  run <<SQL
with p as (select p.amount_kobo, m.interval_months as months from public.payments p join public.member_plans m on m.id = p.plan_id
            where p.space_id = '$sp' and p.recorded_manually),
     s as (select plan_id, next_plan_id, current_period_end from public.subscriptions where space_id = '$sp')
select case
  when (select count(*) from p) > 1 then 'two transfers recorded'
  when exists (select 1 from p where amount_kobo <> 500000) then 'recorded ' || (select amount_kobo from p) || ', not the N5,000 shown'
  when exists (select 1 from p where months <> 1) then 'N5,000 recorded as ' || (select months from p) || ' months'
  when (select count(*) from p) = 1 and (select current_period_end::date <> (now() + interval '5 days' + interval '1 month')::date from s)
    then 'the transfer didn''t add exactly 1 month'
  when '$chose' = 'yes' and (select coalesce(next_plan_id::text, '') <> '$year' from s) then 'her move was confirmed and then lost'
  else 'ok' end
  || ' (recorded: ' || coalesce((select amount_kobo || ' for ' || months || 'm' from p), 'nothing') || ', next '
  || (select case when next_plan_id = '$year' then '12m' else '-' end from s) || ')';
SQL
}

bad1=0; bad2=0
for i in $(seq 1 "$tries"); do
  # 1. The owner's "Mark paid" is being saved while she chooses 12 months.
  setup; o=$(mktemp)
  run > "$o" 2>&1 <<SQL &
begin;
select set_config('application_name', 'plans-mark-$r', true) is null;
$(mark_sql a)
reset role;
select pg_sleep(3);
commit;
SQL
  p=$!; wait_sleep "plans-mark-$r"
  two=$(run 2>&1 <<SQL
begin;
$(choose_sql)
commit;
SQL
)
  wait $p
  chose=$(grep -q '^chose 12' <<<"$two" && echo yes || echo no)
  res=$(check "$chose")
  echo "# order 1, run $i: mark: $(grep -oE '^recorded|ERROR: +[a-z_]+' "$o" | head -1); choose: $(grep -oE 'chose 12|ERROR: +[a-z_]+' <<<"$two" | head -1); $res"
  [[ $res == ok* ]] || bad1=$((bad1+1))

  # 2. Her choice is being saved while the owner presses "Mark paid".
  setup; o=$(mktemp)
  run > "$o" 2>&1 <<SQL &
begin;
select set_config('application_name', 'plans-mark-$r', true) is null;
$(choose_sql)
reset role;
select pg_sleep(3);
commit;
SQL
  p=$!; wait_sleep "plans-mark-$r"
  two=$(run 2>&1 <<SQL
begin;
$(mark_sql b)
commit;
SQL
)
  wait $p
  chose=$(grep -q '^chose 12' "$o" && echo yes || echo no)
  res=$(check "$chose")
  echo "# order 2, run $i: choose: $(grep -oE 'chose 12|ERROR: +[a-z_]+' "$o" | head -1); mark: $(grep -oE '^recorded|ERROR: +[a-z_]+' <<<"$two" | head -1); $res"
  [[ $res == ok* ]] || bad2=$((bad2+1))
done
echo "1..2"
if [ $bad1 -eq 0 ]; then echo "ok 1 - AUD2-13: a transfer being recorded while she chooses a move records exactly what the owner was shown ($tries of $tries runs)"
else echo "not ok 1 - AUD2-13: mark paid first, $bad1 of $tries runs broke a rule"; fi
if [ $bad2 -eq 0 ]; then echo "ok 2 - AUD2-13: a move being chosen while the owner records a transfer is refused as amount_changed, never recorded as a year ($tries of $tries runs)"
else echo "not ok 2 - AUD2-13: move chosen first, $bad2 of $tries runs broke a rule"; fi
[ $((bad1 + bad2)) -eq 0 ]
