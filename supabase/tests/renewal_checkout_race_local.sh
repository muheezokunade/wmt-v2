#!/usr/bin/env bash
# PAYMENTS-CHECK (#334): a card renewal and a checkout started in the same instant, for the same member.
# Without 20270222115000 neither sees the other: the card is charged and a checkout that can also be paid is open.
#   first way   the renewal has claimed them and hasn't finished; they tap Pay
#   second way  their checkout is opening and hasn't finished; the renewal runs
# Local disposable database only: it commits synthetic rows. No Paystack call, no real identity.
set -euo pipefail
db='postgresql://postgres:postgres@127.0.0.1:54322/postgres'
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }

suffix=$(date +%s%N | tail -c 7)  # 6 digits
space="15ace000-0000-4000-8000-00000${suffix}0"
email="renewal-race-$suffix@example.test"
failures=0
ok() { echo "ok $1 - PAYMENTS-CHECK: $2"; }
nok() { echo "not ok $1 - PAYMENTS-CHECK: $2${3:+: $3}"; failures=$((failures+1)); }

run <<SQL
insert into public.spaces (id, slug, name) values ('$space', 'renewal-race-$suffix', 'Renewal race, disposable');
insert into public.member_plans (space_id, name, amount_kobo) values ('$space', 'Monthly', 500000);
SQL
# A member whose month ended a minute ago, with a card that can be charged again.
member() {
  run <<SQL
begin;
insert into auth.users (id, email) values ('$1', '$2-$email');
insert into public.memberships (space_id, user_id) values ('$space', '$1');
with c as (insert into public.billing_customers (space_id, user_id, email) values ('$space', '$1', '$2-$email') returning id),
     m as (insert into public.payment_methods (space_id, customer_id, authorization_code, channel, reusable, is_default)
           select '$space', c.id, 'AUTH_race_$2_$suffix', 'card', true, true from c returning id)
insert into public.subscriptions (space_id, user_id, plan_id, status, payment_method_id, current_period_start, current_period_end, next_charge_at)
select '$space', '$1', (select id from public.member_plans where space_id = '$space'), 'active', m.id,
       now() - interval '1 month', now() - interval '1 minute', now() - interval '1 minute' from m;
commit;
SQL
}
# Waits until the first session has done its part and is holding its transaction open.
held() {
  for _ in $(seq 1 60); do
    if [ "$(run -c "select exists(select from pg_stat_activity where application_name='$1' and wait_event='PgSleep')")" = t ]; then return 0; fi
    sleep .1
  done
  echo "not ok - PAYMENTS-CHECK: $1 never held its transaction open"; exit 1
}
pending() { run -c "select count(*) from public.payments where space_id='$space' and user_id='$1' and status='pending'"; }

one="15ace000-0000-4000-8000-00000${suffix}1"
member "$one" one
run <<SQL >/dev/null &
begin;
set local application_name = 'renewal-race-one-$suffix';
select count(*) from public.claim_renewals(50);
select pg_sleep(3);
commit;
SQL
pid=$!
held "renewal-race-one-$suffix"
said=$(run -c "select public.begin_membership_payment('$space', '$one', 'one-$email') ->> 'reference'" 2>&1 || true)
wait "$pid"
if grep -q renewal_pending <<<"$said"; then ok 1 'a checkout started while the card is being charged is refused (renewal_pending)'
else nok 1 'a checkout started while the card is being charged is refused (renewal_pending)' "$said"; fi
n=$(pending "$one"); if [ "$n" = 1 ]; then ok 2 'one payment open'; else nok 2 'one payment open' "got $n"; fi

two="15ace000-0000-4000-8000-00000${suffix}2"
member "$two" two
run <<SQL >/dev/null &
begin;
set local application_name = 'renewal-race-two-$suffix';
select public.begin_membership_payment('$space', '$two', 'two-$email') ->> 'reference';
select pg_sleep(3);
commit;
SQL
pid=$!
held "renewal-race-two-$suffix"
claimed=$(run -c "set statement_timeout = '2s'" -c "select count(*) from public.claim_renewals(50) where email = 'two-$email'" 2>&1 || true)
wait "$pid"
if [ "$claimed" = 0 ]; then ok 3 'a renewal that runs while their checkout is opening leaves them for the next run, without waiting'
else nok 3 'a renewal that runs while their checkout is opening leaves them for the next run, without waiting' "$claimed"; fi
n=$(pending "$two"); if [ "$n" = 1 ]; then ok 4 'one payment open'; else nok 4 'one payment open' "got $n"; fi
echo "1..4"
exit "$failures"
