#!/usr/bin/env bash
# NO-FEE (870000; Reviewer, #830 08:42): the owner takes the fee off while a checkout for the same member is starting, in two
# real sessions, both ways round.
#   1. The owner's set_fee_free holds its transaction open; a checkout starts meanwhile. It waits on A-05's lock, and once the
#      owner's change is in it must answer exempt: no pending payment for someone who pays no fee.
#   2. A checkout holds its transaction open; the owner tries meanwhile. The owner waits, then is refused (payment_pending),
#      and the member stays an ordinary payer with her one pending payment.
# Local disposable database only: it commits synthetic rows. No Paystack call, no real identity.
set -euo pipefail
db="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }

suffix=$(date +%s%N | tail -c 8)  # 7 digits
space="87200000-0000-4000-8000-0000${suffix}0"
owner="87200000-0000-4000-8000-0000${suffix}1"
one="87200000-0000-4000-8000-0000${suffix}2"
two="87200000-0000-4000-8000-0000${suffix}3"

run <<SQL
begin;
insert into auth.users (id, email) values ('$owner', 'nf-race-o-$suffix@example.test'), ('$one', 'nf-race-1-$suffix@example.test'),
  ('$two', 'nf-race-2-$suffix@example.test');
insert into public.spaces (id, slug, name) values ('$space', 'nf-race-$suffix', 'NO-FEE race, disposable');
insert into public.space_settings (space_id) values ('$space');
insert into public.memberships (space_id, user_id, role) values ('$space', '$owner', 'owner'), ('$space', '$one', 'member'), ('$space', '$two', 'member');
insert into public.member_plans (space_id, name, amount_kobo, trial_days) values ('$space', 'Monthly', 500000, 10);
commit;
SQL

as_owner="select set_config('request.jwt.claims', json_build_object('sub', '$owner', 'role', 'authenticated')::text, true) is null; set local role authenticated;"
wait_sleeping() {
  for i in $(seq 1 60); do
    if [ "$(run -c "select exists(select from pg_stat_activity where application_name='$1' and wait_event='PgSleep')")" = t ]; then return 0; fi
    sleep .1
  done
  return 1
}
failures=0
ok() { echo "ok $1 - NO-FEE: $2"; }
nok() { echo "not ok $1 - NO-FEE: $2${3:+: $3}"; failures=$((failures+1)); }

# 1. The owner first, the checkout waiting.
out1=$(mktemp)
run <<SQL > "$out1" 2>&1 &
begin;
set local statement_timeout = '20s';
select set_config('application_name', 'nf-race-owner-$suffix', true) is null;
$as_owner
select public.set_fee_free('$space', '$one', true, 'A made-up reason');
select pg_sleep(3);
commit;
SQL
pid=$!
wait_sleeping "nf-race-owner-$suffix" || { nok 1 'the owner never held the transaction open'; cat "$out1"; wait "$pid" || true; exit 1; }
set +e
co=$(run -c "select public.begin_membership_payment('$space', '$one', 'nf-race-1-$suffix@example.test') ->> 'reference'" 2>&1)
set -e
wait "$pid" || true
pending=$(run -c "select count(*) from public.payments where space_id='$space' and user_id='$one' and status='pending'")
echo "# 1. checkout during the owner's change: ${co//$'\n'/ }; pending payments: $pending"
if grep -q 'exempt' <<<"$co" && [ "$pending" = 0 ]; then ok 1 'a checkout waiting on the owner answers exempt once the fee is off'; else nok 1 'a checkout waiting on the owner answers exempt' "$co, $pending pending"; fi

# 2. The checkout first, the owner waiting.
out2=$(mktemp)
run <<SQL > "$out2" 2>&1 &
begin;
set local statement_timeout = '20s';
select set_config('application_name', 'nf-race-checkout-$suffix', true) is null;
select public.begin_membership_payment('$space', '$two', 'nf-race-2-$suffix@example.test') ->> 'reference';
select pg_sleep(3);
commit;
SQL
pid=$!
wait_sleeping "nf-race-checkout-$suffix" || { nok 2 'the checkout never held the transaction open'; cat "$out2"; wait "$pid" || true; exit 1; }
set +e
setit=$(run <<SQL 2>&1
begin;
set local statement_timeout = '20s';
$as_owner
select public.set_fee_free('$space', '$two', true, 'A made-up reason');
commit;
SQL
)
set -e
wait "$pid" || true
free=$(run -c "select count(*) from private.fee_free where space_id='$space' and user_id='$two'")
pending=$(run -c "select count(*) from public.payments where space_id='$space' and user_id='$two' and status='pending'")
echo "# 2. the owner during a checkout: $(grep -o 'payment_pending\|ERROR.*' <<<"$setit" | head -1); made free: $free; pending: $pending"
if grep -q 'payment_pending' <<<"$setit" && [ "$free" = 0 ] && [ "$pending" = 1 ]; then ok 2 'the owner waits for the checkout, then is told a payment is being confirmed'
else nok 2 'the owner waits for the checkout, then is refused' "free $free, pending $pending"; fi

echo "1..2"
exit $failures
