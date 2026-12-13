#!/usr/bin/env bash
# F-04: verify the shared coin-spend guard under two local SQL sessions.
# This harness has no remote parameter, app request, real identity, or connector.
set -euo pipefail
db='postgresql://postgres:postgres@127.0.0.1:54322/postgres'
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
run <<'SQL'
insert into auth.users (id,email) values ('f0400000-0000-4000-8000-000000000001','f04-local-only@example.test');
insert into public.spaces(id,slug,name) values ('f0400000-0000-4000-8000-000000000002','f04-local-only','F04 disposable');
insert into public.memberships(space_id,user_id) values ('f0400000-0000-4000-8000-000000000002','f0400000-0000-4000-8000-000000000001');
insert into public.coin_ledger(space_id,user_id,amount,reason,key)
values ('f0400000-0000-4000-8000-000000000002','f0400000-0000-4000-8000-000000000001',120,'F04 test seed','f04-seed');
SQL

spend() {
  run -v attempt="$1" -v first="$2" <<'SQL'
begin;
set local statement_timeout='15s';
select set_config('application_name','f04-disposable-' || :'attempt',true) as ignored \gset
select private.lock_coin_balance('f0400000-0000-4000-8000-000000000002','f0400000-0000-4000-8000-000000000001') >= 100 as can_spend \gset
\if :can_spend
  insert into public.coin_ledger(space_id,user_id,amount,reason,key)
  values ('f0400000-0000-4000-8000-000000000002','f0400000-0000-4000-8000-000000000001',-100,'F04 test debit','f04-'||:'attempt');
  \echo F-04: debit accepted
\else
  \echo F-04: insufficient coins
\endif
\if :first
  select pg_sleep(4);
\endif
commit;
SQL
}
out=$(mktemp)
spend one true > "$out" &
first_pid=$!
# Verify the first transaction actually holds the balance lock before opening the second.
seen=
for i in $(seq 1 40); do
  if [ "$(run -c "select exists(select from pg_stat_activity where application_name='f04-disposable-one' and wait_event='PgSleep')")" = t ]; then seen=1; break; fi
  sleep .1
done
test "$seen" = 1
second=$(spend two false)
wait "$first_pid"
grep -Fx 'F-04: debit accepted' "$out"
test "$second" = 'F-04: insufficient coins'
echo "$second"
test "$(run -c "select m.coins=20 and (select count(*) from public.coin_ledger l where l.space_id=m.space_id and l.user_id=m.user_id and l.amount<0)=1 from public.member_stats m where m.space_id='f0400000-0000-4000-8000-000000000002' and m.user_id='f0400000-0000-4000-8000-000000000001'")" = t
echo 'F-04: exactly one debit committed and 20 coins remain'

# A system-generated correction is a signed ledger delta, not a voluntary spend.
run <<'SQL'
insert into public.coin_ledger(space_id,user_id,amount,reason,key)
values ('f0400000-0000-4000-8000-000000000002','f0400000-0000-4000-8000-000000000001',-30,'F04 disposable system correction','f04-system-correction');
SQL
test "$(run -c "select coins=-10 from public.member_stats where space_id='f0400000-0000-4000-8000-000000000002' and user_id='f0400000-0000-4000-8000-000000000001'")" = t
echo 'F-04: signed synthetic system correction remains independent of the voluntary spend guard'
