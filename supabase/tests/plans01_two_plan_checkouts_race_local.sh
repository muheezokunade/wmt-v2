#!/usr/bin/env bash
# AUD2-13 (re-audit 18 Dec, 1 Jan condition 6: "PLANS-01 merged, with its tests in the race suite").
# In her trial a member opens a 12-month checkout (N50,000) in one tab; the Worker saves its Paystack code. In a
# second tab she opens a 3-month one (N13,500): that closes the first in our records (A-05), but its Paystack Popup
# is still open in the first tab, so she can pay both. Both are paid at the same moment, in two real sessions. Exactly one may give her months, the plan she is on must be that
# payment's, she gets exactly that plan's months, and the other is kept as paid and flagged for a refund by hand
# (F18-12's "payment.duplicate"), never adding its months on top.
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
  r=$(openssl rand -hex 4); sp="$r-0000-4000-8000-000000000001"; A="$r-0000-4000-8000-0000000000a1"
  monthly="$r-0000-4000-8000-000000000002"; year="$r-0000-4000-8000-000000000012"; three="$r-0000-4000-8000-000000000003"
  run -1 >/dev/null <<SQL
insert into auth.users (id, email) values ('$A', 'plans-two-$r@example.test');
update public.profiles set time_zone = 'UTC' where id = '$A';
insert into public.spaces (id, slug, name) values ('$sp', 'plans-two-$r', 'AUD2-13, disposable');
insert into public.memberships (space_id, user_id) values ('$sp', '$A');
insert into public.member_plans (id, space_id, name, amount_kobo, trial_days) values ('$monthly', '$sp', 'Monthly', 500000, 10);
insert into public.member_plans (id, space_id, name, amount_kobo, interval_months, active, offered) values
  ('$year', '$sp', '12 months', 5000000, 12, false, true), ('$three', '$sp', '3 months', 1350000, 3, false, true);
insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at)
  values ('$sp', '$A', '$monthly', 'trialing', now() + interval '3 days');
SQL
}
pay_sql() { echo "select 'paid: ' || public.apply_payment_success('$1', jsonb_build_object('status', 'success', 'amount', $2, 'currency', 'NGN',
  'id', ('x' || substr(md5('$1'), 1, 7))::bit(28)::int, 'paid_at', now()::text, 'channel', 'card'));"; }
wait_sleep() { for j in $(seq 1 80); do [ "$(run -c "select exists(select from pg_stat_activity where application_name = '$1' and wait_event = 'PgSleep')")" = t ] && return; sleep .1; done; }

bad=0
for i in $(seq 1 "$tries"); do
  setup
  # The two checkouts, opened one after the other (two tabs), each given its Paystack code as the Worker does.
  ref12=$(run -c "select public.begin_membership_payment('$sp', '$A', 'plans-two-$r@example.test', '$year') ->> 'reference'")
  run -c "select public.save_checkout_access('$ref12', 'ac_$r' || '12')" >/dev/null
  ref3=$(run -c "select public.begin_membership_payment('$sp', '$A', 'plans-two-$r@example.test', '$three') ->> 'reference'")
  run -c "select public.save_checkout_access('$ref3', 'ac_$r' || '03')" >/dev/null
  [ -n "$ref12" ] && [ -n "$ref3" ] && [ "$ref12" != "$ref3" ] || { echo "Bail out! two checkouts weren't opened"; exit 2; }
  # Which lands first alternates between runs.
  if [ $((i % 2)) -eq 1 ]; then first=$ref12; fa=5000000; second=$ref3; sa=1350000; else first=$ref3; fa=1350000; second=$ref12; sa=5000000; fi
  o=$(mktemp)
  run > "$o" 2>&1 <<SQL &
begin;
select set_config('application_name', 'plans-two-$r', true) is null;
$(pay_sql "$first" "$fa")
select pg_sleep(3);
commit;
SQL
  p=$!; wait_sleep "plans-two-$r"
  two=$(run -c "$(pay_sql "$second" "$sa")" 2>&1)
  wait $p
  res=$(run <<SQL
with pays as (select p.id, p.reference, m.interval_months as months, m.id as plan,
                     exists (select 1 from public.audit_log a where a.target_id = p.id and a.action = 'payment.duplicate') as dup
                from public.payments p join public.member_plans m on m.id = p.plan_id
               where p.space_id = '$sp' and p.status = 'success'),
     s as (select plan_id, current_period_start, current_period_end from public.subscriptions where space_id = '$sp')
select case
  when (select count(*) from pays) <> 2 then 'expected two paid checkouts, found ' || (select count(*) from pays)
  when (select count(*) from pays where not dup) <> 1 then (select count(*) from pays where not dup) || ' payments gave months'
  when (select plan_id from s) <> (select plan from pays where not dup) then 'she is on a different plan from the payment that counted'
  when (select current_period_end <> current_period_start + make_interval(months => (select months from pays where not dup)) from s)
    then 'months given: ' || (select round(extract(epoch from current_period_end - current_period_start) / 2629800) from s)
  else 'ok' end
  || ' (counted: ' || coalesce((select months::text from pays where not dup limit 1), '?') || ' months; flagged: '
  || coalesce((select string_agg(months::text, ',') from pays where dup), 'none') || ')';
SQL
)
  echo "# run $i: first $( [ "$first" = "$ref12" ] && echo 12m || echo 3m ) $(grep -oE 'paid: [a-z_]+' "$o"), second $(grep -oE 'paid: [a-z_]+|ERROR:.*' <<<"$two" | head -1); $res"
  [[ $res == ok* ]] || bad=$((bad+1))
done
echo "1..1"
if [ $bad -eq 0 ]; then echo "ok 1 - AUD2-13: two checkouts for different plans paid at once give one plan's months, and flag the other ($tries of $tries runs)"
else echo "not ok 1 - AUD2-13: in $bad of $tries runs two plans paid at once broke a rule"; exit 1; fi
