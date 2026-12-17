#!/usr/bin/env bash
# MT-03: two people prepare the same Space's payout at the same moment, then two send it at the same moment, in real
# sessions. One payout is made, and one transfer is started. Local disposable database only: synthetic rows with
# fresh ids, and the switch is put back.
set -uo pipefail
db=${MT_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
tries=${MT_TRIES:-3}; bad=0
was=$(run -c "select enabled from public.platform_flags where key = 'owner_payouts'")
run -c "insert into public.platform_flags (key, enabled, reason) values ('owner_payouts', true, 'MT-03 race test') on conflict (key) do update set enabled = true"
for i in $(seq 1 "$tries"); do
  r=$(openssl rand -hex 4); id() { echo "$r-0000-4000-8000-0000000000$1"; }
  run -1 >/dev/null <<SQL
insert into auth.users (id, email) select ('$r-0000-4000-8000-0000000000' || x)::uuid, 'mt03-$r-' || x || '@example.test' from unnest(array['a0','f1','f2']) x;
insert into public.spaces (id, slug, name) values ('$(id 01)', 'mt03-$r', 'MT-03, disposable');
insert into public.memberships (space_id, user_id, role) values ('$(id 01)', '$(id a0)', 'owner');
insert into public.memberships (space_id, user_id, role) select id, u::uuid, 'admin' from public.spaces, unnest(array['$(id f1)','$(id f2)']) u where slug = 'wmt';
insert into public.payments (space_id, user_id, reference, amount_kobo, fees_kobo, status, paid_at, verified_at)
  values ('$(id 01)', '$(id a0)', 'mt03-race-$r', 500000, 17500, 'success', now() - interval '8 days', now() - interval '8 days');
insert into public.space_payout_accounts (space_id, bank_name, account_name, account_last4, recipient_code, usable_from)
  values ('$(id 01)', 'Test Bank', 'Race', '1234', 'RCP_race$r', now() - interval '1 hour');
SQL
  session() { # $1 name, $2 hold seconds, $3 sql, $4 user (empty: the Worker)
    run <<SQL
begin;
select set_config('application_name', 'mt03-$r-$1', true) is null;
$([ -n "${4:-}" ] && echo "select set_config('request.jwt.claims', json_build_object('sub', '$4', 'role', 'authenticated', 'aal', 'aal2')::text, true) is null; set local role authenticated;")
$3
select pg_sleep($2);
commit;
SQL
  }
  both() { # $1 sql, $2 first user, $3 second user
    o=$(mktemp); session first 2 "$1" "$2" > "$o" 2>&1 & p=$!
    for j in $(seq 1 80); do
      [ "$(run -c "select exists(select from pg_stat_activity where application_name = 'mt03-$r-first' and wait_event = 'PgSleep')")" = t ] && break
      sleep .1
    done
    two=$(session second 0 "${4:-$1}" "$3" 2>&1); wait $p; one=$(cat "$o"); rm -f "$o"
  }
  both "select 'prepared: ' || (public.prepare_payout('$(id 01)') is not null);" "$(id f1)" "$(id f2)"
  n=$(run -c "select count(*) from public.space_payouts where space_id = '$(id 01)'")
  second=$(grep -oE 'prepared: [a-z]+|ERROR:.*' <<<"$two" | head -1)
  run -c "update public.space_payouts set status = 'approved', approved_by = case when prepared_by = '$(id f1)' then '$(id f2)'::uuid else '$(id f1)'::uuid end where space_id = '$(id 01)'"
  pay=$(run -c "select id from public.space_payouts where space_id = '$(id 01)' limit 1")
  both "select 'start: ' || (public.claim_payout('$pay', '$(id f1)') ->> 'again');" "" "" "select 'start: ' || (public.claim_payout('$pay', '$(id f2)') ->> 'again');"
  starts=$(printf '%s\n%s\n' "$one" "$two" | grep -c '^start: false')
  echo "# run $i: payouts: $n of 1 (second: $second); transfers started: $starts of 1"
  if [ "$n" != 1 ] || [ "$starts" != 1 ] || ! grep -q payout_open <<<"$second"; then bad=$((bad+1)); fi
  run -c "delete from public.space_payouts where space_id = '$(id 01)'; delete from public.memberships where user_id in ('$(id f1)', '$(id f2)')" 2>/dev/null
done
if [ -n "$was" ]; then run -c "update public.platform_flags set enabled = '$was' where key = 'owner_payouts'"; else run -c "delete from public.platform_flags where key = 'owner_payouts'"; fi
echo "1..1"
if [ $bad -eq 0 ]; then echo "ok 1 - MT-03: two people at once make one payout and start one transfer, in $tries of $tries runs"
else echo "not ok 1 - MT-03: in $bad of $tries runs there were two payouts or two transfers"; exit 1; fi
