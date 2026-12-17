#!/usr/bin/env bash
# F18-12: two checkouts she had open at once are confirmed as paid at the same moment, in two real
# sessions. On main's schema both give a month (exit 1). With the F18-12 migration one gives its month
# and the other is flagged. Half the runs are a member's first ever payment, with no subscription row
# yet for the two to wait on. Local disposable database only: synthetic rows with fresh ids; no remote
# parameter, app request, real identity or connector.
set -uo pipefail
db=${F18_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
tries=${F18_TRIES:-3}; bad=0; met=0
for i in $(seq 1 $((tries * 2))); do
  first=$(( i > tries ))
  r=$(openssl rand -hex 4); sp="$r-0000-4000-8000-000000000001"; A="$r-0000-4000-8000-0000000000a1"
  run -1 >/dev/null <<SQL || { echo "not ok 1 - F18-12: setup failed"; exit 2; }
insert into auth.users (id, email) values ('$A', 'f18-12-$r@example.test');
insert into public.spaces (id, slug, name) values ('$sp', 'f18-12-$r', 'F18-12, disposable');
insert into public.memberships (space_id, user_id) values ('$sp', '$A');
insert into public.member_plans (id, space_id, name, amount_kobo) values ('$r-0000-4000-8000-000000000002', '$sp', 'Monthly', 500000);
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
  select '$sp', '$A', '$r-0000-4000-8000-000000000002', 'active', now() - interval '27 days', now() + interval '4 days', now() + interval '4 days' where $first = 0;
insert into public.payments (space_id, user_id, reference, amount_kobo, currency, kind, status, created_at) values
  ('$sp', '$A', 'f1812-$r-1', 500000, 'NGN', 'membership', 'pending', now() - interval '2 hours'),
  ('$sp', '$A', 'f1812-$r-2', 500000, 'NGN', 'membership', 'pending', now() - interval '1 hour');
SQL
  pay() { echo "select 'paid: ' || public.apply_payment_success('f1812-$r-$1', jsonb_build_object('status', 'success', 'amount', 500000, 'currency', 'NGN',
    'id', ('x' || substr('$r', 1, 6))::bit(24)::int * 2 + $1, 'paid_at', now()::text, 'channel', 'card'));"; }
  o=$(mktemp); o2=$(mktemp)
  # Session one applies the first and holds its transaction open for 2 s; session two arrives meanwhile.
  run > "$o" 2>&1 <<SQL &
begin;
select set_config('application_name', 'f18-12-$r', true) is null;
$(pay 1)
select pg_sleep(2);
commit;
SQL
  p=$!
  for j in $(seq 1 80); do
    [ "$(run -c "select exists(select from pg_stat_activity where application_name = 'f18-12-$r' and wait_event = 'PgSleep')")" = t ] && break
    sleep .1
  done
  { echo "select set_config('application_name', 'f18-12-$r-two', false) is null;"; pay 2; } | run > "$o2" 2>&1 &
  q=$!
  for j in $(seq 1 15); do
    [ "$(run -c "select exists(select from pg_stat_activity where application_name = 'f18-12-$r-two' and wait_event_type = 'Lock')")" = t ] && { met=$((met+1)); break; }
    sleep .1
  done
  wait $p $q
  ahead=$(run -c "select round(extract(epoch from current_period_end - now()) / 86400 - $(( first ? 0 : 4 ))) from public.subscriptions where space_id = '$sp'")
  paid=$(run -c "select count(*) from public.payments where space_id = '$sp' and status = 'success'")
  flagged=$(run -c "select count(*) from public.audit_log where space_id = '$sp' and action = 'payment.duplicate'")
  echo "# run $i ($([ $first = 1 ] && echo 'first payment' || echo 'renewing')): $(grep -h -oE 'paid: [a-z]+|ERROR:.*' "$o" "$o2" | tr '\n' ' ')- recorded as paid: $paid; days added: $ahead; flagged: $flagged"
  if [ "$paid" != 2 ] || [ "$flagged" != 1 ] || [ "$ahead" -gt 31 ] || [ "$ahead" -lt 28 ]; then bad=$((bad+1)); fi
done
echo "1..1"
tries=$((tries * 2))
if [ $met -ne "$tries" ]; then echo "not ok 1 - F18-12: the two sessions met in only $met of $tries runs"; exit 2
elif [ $bad -eq 0 ]; then echo "ok 1 - F18-12: two checkouts paid at the same moment give one month and one flag ($tries of $tries runs)"
else echo "not ok 1 - F18-12: in $bad of $tries runs both payments gave a month"; exit 1; fi
