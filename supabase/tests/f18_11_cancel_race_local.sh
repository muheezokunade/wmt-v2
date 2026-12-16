#!/usr/bin/env bash
# F18-11: a member cancels at the moment her renewal payment is applied, in two real sessions.
# On main's schema the cancel goes through on the old quote: she leaves on the old date although
# she has just paid a month further (exit 1). With the F18-11 migration the cancel waits for the
# payment and is refused, so she keeps the month she paid for. Local disposable database only:
# synthetic rows with fresh ids; no remote parameter, app request, real identity or connector.
set -uo pipefail
db=${F18_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
tries=${F18_TRIES:-3}; bad=0
for i in $(seq 1 "$tries"); do
  r=$(openssl rand -hex 4); sp="$r-0000-4000-8000-000000000001"; A="$r-0000-4000-8000-0000000000a1"
  run -1 >/dev/null <<SQL
insert into auth.users (id, email) values ('$A', 'f18-11-$r@example.test');
update public.profiles set time_zone = 'UTC' where id = '$A';
insert into public.spaces (id, slug, name) values ('$sp', 'f18-11-$r', 'F18-11, disposable');
insert into public.memberships (space_id, user_id) values ('$sp', '$A');
insert into public.member_plans (id, space_id, name, amount_kobo) values ('$r-0000-4000-8000-000000000002', '$sp', 'Monthly', 500000);
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
  values ('$sp', '$A', '$r-0000-4000-8000-000000000002', 'active', now() - interval '27 days', now() + interval '4 days', now() + interval '4 days');
SQL
  # Her renewal checkout, and the quote her Cancel screen is showing (4 days left).
  ref=$(run -c "select public.begin_membership_payment('$sp', '$A', 'f18-11-$r@example.test') ->> 'reference'")
  quote=$(run -c "select (private.exit_quote('$sp', '$A') ->> 'amount_kobo')")
  o=$(mktemp)
  # Session one: the verified payment is applied and its transaction held open for 3 s.
  run > "$o" 2>&1 <<SQL &
begin;
select set_config('application_name', 'f18-11-$r', true) is null;
select 'paid: ' || public.apply_payment_success('$ref', jsonb_build_object('status', 'success', 'amount', 500000, 'currency', 'NGN',
  'id', ('x' || substr('$r', 1, 7))::bit(28)::int, 'paid_at', now()::text, 'channel', 'card'));
select pg_sleep(3);
commit;
SQL
  p=$!
  for j in $(seq 1 80); do
    [ "$(run -c "select exists(select from pg_stat_activity where application_name = 'f18-11-$r' and wait_event = 'PgSleep')")" = t ] && break
    sleep .1
  done
  # Session two: she taps Cancel on the quote she was shown.
  two=$(run 2>&1 <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub', '$A', 'role', 'authenticated')::text, true) is null;
set local role authenticated;
select 'cancelled, access to ' || (public.cancel_membership('$sp', $quote) ->> 'access_until');
commit;
SQL
)
  wait $p
  paid_to=$(run -c "select to_char(max(current_period_end) at time zone 'UTC', 'DD Mon') from public.subscriptions where space_id = '$sp' and user_id = '$A'")
  leaves=$(run -c "select coalesce(to_char(max(access_until) at time zone 'UTC', 'DD Mon'), 'not leaving') from public.membership_exits where space_id = '$sp'")
  echo "# run $i: $(grep -oE 'paid: [a-z]+' "$o"); cancel: $(grep -oE 'cancelled, access to [^ ]+|ERROR:.*' <<<"$two" | head -1); paid to $paid_to; leaves: $leaves"
  if [ "$leaves" != 'not leaving' ] && [ "$leaves" != "$paid_to" ]; then bad=$((bad+1)); fi
done
echo "1..1"
if [ $bad -eq 0 ]; then echo "ok 1 - F18-11: a cancel at the moment her renewal is applied never leaves her paid beyond her leaving date ($tries of $tries runs)"
else echo "not ok 1 - F18-11: in $bad of $tries runs she paid a month further but leaves on the old date"; exit 1; fi
