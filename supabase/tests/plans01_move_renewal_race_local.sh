#!/usr/bin/env bash
# AUD2-13 (re-audit 18 Dec, 1 Jan condition 6: "PLANS-01 merged, with its tests in the race suite").
# A member chooses a move to the 12-month plan at the moment her monthly card renewal is claimed, in two real
# sessions, both ways round:
#   1. the renewal is claimed first and its transaction held open while she chooses;
#   2. she chooses first and her transaction is held open while the renewal job runs.
# Either way the charge must be the price of the plan the payment records, the months it gives must be that
# plan's, and a move she was told went through must never be lost: it is either this charge or kept for the next.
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

# A monthly member whose renewal is due now, with a reusable card on file.
setup() {
  r=$(openssl rand -hex 4); sp="$r-0000-4000-8000-000000000001"; A="$r-0000-4000-8000-0000000000a1"
  monthly="$r-0000-4000-8000-000000000002"; year="$r-0000-4000-8000-000000000012"
  run -1 >/dev/null <<SQL
insert into auth.users (id, email) values ('$A', 'plans-race-$r@example.test');
update public.profiles set time_zone = 'UTC' where id = '$A';
insert into public.spaces (id, slug, name) values ('$sp', 'plans-race-$r', 'AUD2-13, disposable');
insert into public.memberships (space_id, user_id) values ('$sp', '$A');
insert into public.member_plans (id, space_id, name, amount_kobo) values ('$monthly', '$sp', 'Monthly', 500000);
insert into public.member_plans (id, space_id, name, amount_kobo, interval_months, active, offered)
  values ('$year', '$sp', '12 months', 5000000, 12, false, true);
insert into public.billing_customers (space_id, user_id, email) values ('$sp', '$A', 'plans-race-$r@example.test');
insert into public.payment_methods (space_id, customer_id, authorization_code, reusable, is_default, last4)
  select '$sp', id, 'AUTH_plans_race_$r', true, true, '4081' from public.billing_customers where space_id = '$sp' and user_id = '$A';
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at, payment_method_id)
  values ('$sp', '$A', '$monthly', 'active', now() - interval '1 month', now() - interval '1 minute', now() - interval '1 minute',
          (select id from public.payment_methods where authorization_code = 'AUTH_plans_race_$r'));
SQL
}
claim_sql() { echo "select reference || ' ' || amount_kobo from public.claim_renewals(500) where subscription_id = (select id from public.subscriptions where space_id = '$sp');"; }
choose_sql() {
  cat <<SQL
select set_config('request.jwt.claims', json_build_object('sub', '$A', 'role', 'authenticated')::text, true) is null;
set local role authenticated;
select 'chose ' || (public.choose_next_plan('$sp', '$year') ->> 'months');
SQL
}
wait_sleep() { for j in $(seq 1 80); do [ "$(run -c "select exists(select from pg_stat_activity where application_name = '$1' and wait_event = 'PgSleep')")" = t ] && return; sleep .1; done; }
# Pays the claimed renewal (the amount Paystack would charge) and checks the three rules. Prints "ok" or why not.
settle_and_check() {
  local ref=$1 chose=$2
  if [ -n "$ref" ]; then
    local amount; amount=$(run -c "select amount_kobo from public.payments where reference = '$ref'")
    run -c "select public.apply_payment_success('$ref', jsonb_build_object('status', 'success', 'amount', $amount, 'currency', 'NGN',
      'id', ('x' || substr(md5('$ref'), 1, 7))::bit(28)::int, 'paid_at', now()::text, 'channel', 'card'))" >/dev/null
  fi
  run <<SQL
with p as (select p.amount_kobo, m.amount_kobo as price, m.interval_months as months
             from public.payments p join public.member_plans m on m.id = p.plan_id where p.reference = '$ref'),
     s as (select plan_id, next_plan_id, current_period_start, current_period_end from public.subscriptions where space_id = '$sp')
select case
  when '$ref' = '' then 'no renewal was claimed'
  when (select amount_kobo <> price from p) then 'charged ' || (select amount_kobo from p) || ' for a plan priced ' || (select price from p)
  when (select current_period_end <> current_period_start + make_interval(months => (select months from p)) from s)
    then 'the months given are not the paid plan''s'
  when '$chose' = 'yes' and (select plan_id <> '$year' and coalesce(next_plan_id::text, '') <> '$year' from s)
    then 'her move was confirmed and then lost'
  else 'ok' end
  || ' (charged ' || coalesce((select amount_kobo::text from p), '-') || ', plan ' || (select case when plan_id = '$year' then '12m' else '1m' end from s)
  || ', next ' || (select case when next_plan_id = '$year' then '12m' when next_plan_id is null then '-' else '1m' end from s) || ')';
SQL
}

bad1=0; bad2=0
for i in $(seq 1 "$tries"); do
  # 1. The renewal job claims her (and would charge the card) while she taps "Move to 12 months".
  setup; o=$(mktemp)
  run > "$o" 2>&1 <<SQL &
begin;
select set_config('application_name', 'plans-race-$r', true) is null;
$(claim_sql)
select pg_sleep(3);
commit;
SQL
  p=$!; wait_sleep "plans-race-$r"
  two=$(run 2>&1 <<SQL
begin;
$(choose_sql)
commit;
SQL
)
  wait $p
  ref=$(grep -oE '^wmt_r[0-9a-f]+' "$o" | head -1)
  chose=$(grep -q '^chose 12' <<<"$two" && echo yes || echo no)
  res=$(settle_and_check "$ref" "$chose")
  echo "# order 1, run $i: choose: $(grep -oE 'chose 12|ERROR: +[a-z_]+' <<<"$two" | head -1); $res"
  [[ $res == ok* ]] || bad1=$((bad1+1))

  # 2. She taps "Move to 12 months" while the renewal job runs.
  setup; o=$(mktemp)
  run > "$o" 2>&1 <<SQL &
begin;
select set_config('application_name', 'plans-race-$r', true) is null;
$(choose_sql)
reset role;
select pg_sleep(3);
commit;
SQL
  p=$!; wait_sleep "plans-race-$r"
  during=$(run -c "$(claim_sql)" 2>&1 | grep -oE '^wmt_r[0-9a-f]+' | head -1)
  wait $p
  after=$(run -c "$(claim_sql)" 2>&1 | grep -oE '^wmt_r[0-9a-f]+' | head -1)
  ref=${during:-$after}
  chose=$(grep -q '^chose 12' "$o" && echo yes || echo no)
  res=$(settle_and_check "$ref" "$chose")
  echo "# order 2, run $i: claimed $([ -n "$during" ] && echo during || echo after) her choice; $res"
  [[ $res == ok* ]] || bad2=$((bad2+1))
done
echo "1..2"
if [ $bad1 -eq 0 ]; then echo "ok 1 - AUD2-13: a move chosen while her renewal is being claimed is charged right or kept for the next ($tries of $tries runs)"
else echo "not ok 1 - AUD2-13: renewal claimed first, $bad1 of $tries runs broke a rule"; fi
if [ $bad2 -eq 0 ]; then echo "ok 2 - AUD2-13: a renewal claimed while she is choosing a move charges the plan it records ($tries of $tries runs)"
else echo "not ok 2 - AUD2-13: move chosen first, $bad2 of $tries runs broke a rule"; fi
[ $((bad1 + bad2)) -eq 0 ]
