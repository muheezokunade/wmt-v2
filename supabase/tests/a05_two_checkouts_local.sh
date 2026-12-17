#!/usr/bin/env bash
# A-05: two checkouts started at once for the same member and plan (Reviewer, 17:05 on #27).
# Two local SQL sessions call the real public.begin_membership_payment, as two Worker requests do
# when a member double-taps Pay or has the app open in two tabs:
#   session one  starts a checkout and holds its transaction open (pg_sleep), as the Worker's request
#                is still waiting on Paystack;
#   session two  starts a second checkout for the same member while session one is still open.
# Without the A-05 fix both commit a pending payment with its own reference, so Paystack gets two
# transactions and both can be paid (the audit's 2 payments and 62 days). With it, session two waits
# for session one, then refuses with checkout_open, and there is one pending payment. Once the Worker
# has saved Paystack's access code, a third start reuses the same reference and code, and a pending
# card renewal refuses a new checkout.
# Local disposable database only: it commits synthetic rows. No Paystack call, no real identity.
set -euo pipefail
db='postgresql://postgres:postgres@127.0.0.1:54322/postgres'
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }

suffix=$(date +%s%N | tail -c 8)  # 7 digits
space="a0510000-0000-4000-8000-0000${suffix}0"
member="a0510000-0000-4000-8000-0000${suffix}1"
email="a05-race-$suffix@example.test"

run <<SQL
begin;
insert into auth.users (id, email) values ('$member', '$email');
insert into public.spaces (id, slug, name) values ('$space', 'a05-race-$suffix', 'A-05 race, disposable');
insert into public.memberships (space_id, user_id) values ('$space', '$member');
insert into public.member_plans (space_id, name, amount_kobo, trial_days) values ('$space', 'Monthly', 500000, 10);
commit;
SQL

one_out=$(mktemp)
run <<SQL > "$one_out" 2>&1 &
begin;
set local statement_timeout = '20s';
select set_config('application_name', 'a05-race-one-$suffix', true) as ignored \gset
select 'one: ' || (public.begin_membership_payment('$space', '$member', '$email') ->> 'reference');
select pg_sleep(4);
commit;
SQL
one_pid=$!

# Session two starts only once session one has its payment and is holding the transaction open.
seen=
for i in $(seq 1 60); do
  if [ "$(run -c "select exists(select from pg_stat_activity where application_name='a05-race-one-$suffix' and wait_event='PgSleep')")" = t ]; then seen=1; break; fi
  sleep .1
done
if [ "$seen" != 1 ]; then echo 'not ok - A-05: session one never held its transaction open'; cat "$one_out"; wait "$one_pid" || true; exit 1; fi

set +e
two_out=$(run <<SQL 2>&1
begin;
set local statement_timeout = '20s';
select 'two: ' || (public.begin_membership_payment('$space', '$member', '$email') ->> 'reference');
commit;
SQL
)
two_rc=$?
wait "$one_pid"; one_rc=$?
set -e

echo "# session one: exit $one_rc, $(grep -E '^one:|ERROR' "$one_out" | tr '\n' ' ')"
echo "# session two: exit $two_rc, $(grep -E '^two:|ERROR' <<<"$two_out" | tr '\n' ' ')"
pending=$(run -c "select count(*) from public.payments where space_id='$space' and user_id='$member' and status='pending'")
echo "# pending payments for the member after both: $pending"

failures=0
ok() { echo "ok $1 - A-05: $2"; }
nok() { echo "not ok $1 - A-05: $2${3:+: $3}"; failures=$((failures+1)); }
first=$(grep -oE '^one: wmt_[0-9a-f]{32}' "$one_out" | cut -c6- || true)
if [ "$one_rc" -eq 0 ] && [ -n "$first" ]; then ok 1 'the first checkout starts'; else nok 1 'the first checkout starts' "exit $one_rc"; fi
if [ "$pending" = 1 ]; then ok 2 'two checkouts at once leave one pending payment'; else nok 2 'two checkouts at once leave one pending payment' "got $pending"; fi
if [ "$two_rc" -ne 0 ] && grep -q 'checkout_open' <<<"$two_out"; then ok 3 'the second, started while the first is opening, is refused (checkout_open)'
else nok 3 'the second, started while the first is opening, is refused (checkout_open)' "$(grep -E '^two:|ERROR' <<<"$two_out" | tr '\n' ' ')"; fi

# The Worker saves Paystack's access code; a start after that reopens the same transaction.
set +e
third=$(run 2>&1 <<SQL
select public.save_checkout_access('$first', 'qa-access-$suffix');
select (j ->> 'reference') || ' ' || (j ->> 'access_code') || ' ' || coalesce(j ->> 'reused', 'false')
  from (select public.begin_membership_payment('$space', '$member', '$email') j) x;
SQL
)
set -e
third=$(tail -n1 <<<"$third")
if [ "$third" = "$first qa-access-$suffix true" ]; then ok 4 'a later start reuses the open checkout: same reference and access code'
else nok 4 'a later start reuses the open checkout: same reference and access code' "$(tr '\n' ' ' <<<"$third")"; fi
pending=$(run -c "select count(*) from public.payments where space_id='$space' and user_id='$member' and status='pending'")
if [ "$pending" = 1 ]; then ok 5 'still one pending payment'; else nok 5 'still one pending payment' "got $pending"; fi

# A card renewal (wmt_r…) being charged: a checkout by hand now would pay twice.
set +e
renewal=$(run 2>&1 <<SQL
update public.payments set status = 'abandoned' where space_id='$space' and user_id='$member' and status='pending';
insert into public.payments (space_id, user_id, reference, amount_kobo, currency, kind, status, created_at)
values ('$space', '$member', 'wmt_r' || replace(gen_random_uuid()::text, '-', ''), 500000, 'NGN', 'membership', 'pending', private.rules_now());
select public.begin_membership_payment('$space', '$member', '$email') ->> 'reference';
SQL
)
set -e
if grep -q 'renewal_pending' <<<"$renewal"; then ok 6 'a pending card renewal refuses a new checkout (renewal_pending)'
else nok 6 'a pending card renewal refuses a new checkout (renewal_pending)' "$(tr '\n' ' ' <<<"$renewal" | cut -c1-200)"; fi
echo "1..6"
exit "$failures"
