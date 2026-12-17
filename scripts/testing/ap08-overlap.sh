#!/usr/bin/env bash
# AP-08 (#297): two real database sessions claim pending payments at the same time. Session A claims and
# holds its transaction open; session B claims meanwhile. B must not get any payment A holds (skip
# locked), and after A commits, a third claim gets nothing while the leases last. LOCAL database only:
# it commits synthetic rows, so it refuses any URL that isn't 127.0.0.1.
set -euo pipefail
DB="${1:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB" in postgresql://*@127.0.0.1:*) ;; *) echo "refusing a non-local database" >&2; exit 2 ;; esac
q() { psql "$DB" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
NOW="2025-03-01 12:00+00"
q <<SQL
insert into auth.users (id, email) values ('a0897100-0000-4000-8000-0000000000e1', 'ap08-overlap@example.test');
insert into public.spaces (id, slug, name) values ('a0897100-0000-4000-8000-0000000000a1', 'ap08-overlap', 'Overlap');
insert into public.space_settings (space_id) values ('a0897100-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id) values ('a0897100-0000-4000-8000-0000000000a1', 'a0897100-0000-4000-8000-0000000000e1');
insert into public.payments (space_id, user_id, reference, amount_kobo, currency, kind, status, created_at)
select 'a0897100-0000-4000-8000-0000000000a1', 'a0897100-0000-4000-8000-0000000000e1', 'ap08o_' || lpad(i::text, 2, '0'), 500000, 'NGN', 'membership', 'pending',
       timestamptz '$NOW' - make_interval(mins => 25 - i)
  from generate_series(0, 9) i;
SQL
# A: claim 5, then keep the transaction (and its row locks) open for 6 seconds.
( q -c "begin" -c "set local wmt.test_now = '$NOW'" -c "select reference from public.claim_pending_payments(5)" -c "select pg_sleep(6)" -c "commit" \
    | grep '^ap08o_' > /tmp/ap08-a.txt ) &
sleep 2
q -c "set wmt.test_now = '$NOW'" -c "select reference from public.claim_pending_payments(20)" | grep '^ap08o_' > /tmp/ap08-b.txt || true
wait
q -c "set wmt.test_now = '$NOW'" -c "select reference from public.claim_pending_payments(20)" | grep '^ap08o_' > /tmp/ap08-c.txt || true
a=$(wc -l < /tmp/ap08-a.txt); b=$(wc -l < /tmp/ap08-b.txt); both=$(sort /tmp/ap08-a.txt /tmp/ap08-b.txt | uniq -d | wc -l); c=$(wc -l < /tmp/ap08-c.txt)
echo "A claimed $a: $(paste -sd' ' /tmp/ap08-a.txt)"
echo "B claimed $b while A was open: $(paste -sd' ' /tmp/ap08-b.txt)"
echo "Claimed by both: $both. A third claim after both: $c"
echo "1..4"
[ "$a" -eq 5 ] && echo "ok 1 - A claimed the 5 oldest" || echo "not ok 1 - A claimed $a"
[ "$(head -1 /tmp/ap08-a.txt)" = ap08o_00 ] && echo "ok 2 - oldest first" || echo "not ok 2 - A started at $(head -1 /tmp/ap08-a.txt)"
[ "$both" -eq 0 ] && [ "$b" -eq 5 ] && echo "ok 3 - the overlapping session got the other 5, none of A's" || echo "not ok 3 - overlap $both, B got $b"
[ "$c" -eq 0 ] && echo "ok 4 - nothing handed out again while the leases last" || echo "not ok 4 - a third claim got $c"
