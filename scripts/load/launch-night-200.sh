#!/usr/bin/env bash
# LAUNCH-NIGHT-200 (#27, Reviewer 22 Dec): sign-ups open on Goal-Setting Night. On a throwaway local Postgres with every
# migration (made-up people only): 80 members already in, then 200 newcomers join within SPREAD seconds while the 80
# tick at the same time, then the 11pm close with everyone in, then the first morning. Prints the slowest calls, every
# error, and anyone left without a place in the group, a day tomorrow, a trial after their first tick, or on the
# admin's list to be put in a family.
# Usage: scripts/load/launch-night-200.sh [AT] [NEW] [OLD] [SPREAD]
#   AT: the Lagos time sign-ups open and people join: 2030 (8:30pm, default), 2320 (11:20pm) or 0010 (just after midnight)
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
BIN=${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin | tail -1)}
AT=${1:-2030}; NEW=${2:-200}; OLD=${3:-80}; SPREAD=${4:-60}
WORK=$(mktemp -d); PORT=${PORT:-55447}
as_db() { if [ "$(id -u)" = 0 ]; then su -s /bin/bash nobody -c "$*"; else bash -c "$*"; fi; }
[ "$(id -u)" = 0 ] && chown nobody "$WORK"
trap 'as_db "$BIN/pg_ctl -D $WORK/data stop -m fast" >/dev/null 2>&1 || true; rm -rf "$WORK"' EXIT
as_db "$BIN/initdb -D $WORK/data -U postgres -A trust >/dev/null && $BIN/pg_ctl -D $WORK/data -o \"-p $PORT -k $WORK -c listen_addresses='' -c max_connections=400\" -l $WORK/log start >/dev/null"
PSQL=(psql -X -q -h "$WORK" -p "$PORT" -U postgres -v ON_ERROR_STOP=1)
"${PSQL[@]}" -f "$ROOT/scripts/security/supabase-stub.sql" >/dev/null
"${PSQL[@]}" -c "create or replace function auth.uid() returns uuid language sql stable as \$\$ select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid \$\$; create or replace function auth.role() returns text language sql stable as \$\$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role') \$\$;" >/dev/null
for f in "$ROOT"/supabase/migrations/*.sql; do
  sed -E 's/^\s*create extension if not exists pg_cron[^;]*;/-- pg_cron skipped locally/I' "$f" | "${PSQL[@]}" >/dev/null
done
"${PSQL[@]}" -f "$ROOT/scripts/load/launch-night-setup.sql" >/dev/null

# Lagos is UTC+1. When people join, the Lagos day the 80 tick on, and the month of the newcomers' first day (Welcome
# saves the starter plan for tomorrow's month).
case $AT in
  2030) MONTH=2026-12-01; JOIN='2026-12-30 19:30+00'; DAY=2026-12-30; CLOSE='2026-12-30 22:05+00'; MORNING='2026-12-31 06:00+00'; FIRST=2026-12-31;;
  2320) MONTH=2026-12-01; JOIN='2026-12-30 22:20+00'; DAY=2026-12-30; CLOSE='2026-12-30 22:35+00'; MORNING='2026-12-31 06:00+00'; FIRST=2026-12-31;;
  0010) MONTH=2027-01-01; JOIN='2026-12-30 23:10+00'; DAY=2026-12-31; CLOSE='2026-12-31 22:05+00'; MORNING='2027-01-01 06:00+00'; FIRST=2027-01-01;;
  *) echo "AT is 2030, 2320 or 0010"; exit 2;;
esac

# The 80 who are already in: they joined the day before (as members moved in before launch would be), finished Welcome,
# set December's goal and pay.
for m in $(seq 1 "$OLD"); do
  sed -e "s/'2b000000-0000-4000-8000-'/'3c000000-0000-4000-8000-'/" -e "s/launch-' || :'n'/old-' || :'n'/g" \
    "$ROOT/scripts/load/launch-night-newcomer.sql" | psql -X -h "$WORK" -p "$PORT" -U postgres -v n="$m" -v at='2026-12-29 10:00+00' -v month=2026-12-01 -f - >/dev/null 2>&1
done
"${PSQL[@]}" -c "insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_end)
  select m.space_id, m.user_id, (select id from public.member_plans where space_id = m.space_id and active limit 1), 'active', '2027-01-20'
    from public.memberships m where m.user_id::text like '3c000000-%' on conflict do nothing" >/dev/null 2>&1 || echo "note: couldn't mark the 80 as paying"
# Locally the rows are stamped with today's real date; stamp them with the day they joined, as on the night.
"${PSQL[@]}" -c "update public.memberships set created_at = '2026-12-29 10:00+00' where user_id::text like '3c000000-%' or user_id::text like '1a000000-%'" >/dev/null
# They've been closed every night since, as the cron job does: close up to the night before.
for i in $(seq 1 40); do
  c=$("${PSQL[@]}" -At -c "select set_config('wmt.test_now', '2026-12-29 22:05+00', false); select private.close_due_days();" | tail -1)
  [ "$c" = 0 ] && break
done
echo "Ready: $("${PSQL[@]}" -At -c "select count(*) from public.memberships where user_id::text like '3c000000-%' and status = 'active'") members already in."

# The night: newcomers join over SPREAD seconds while the 80 tick, all at once.
start=$(date +%s.%N)
for n in $(seq 1 "$NEW"); do
  ( sleep "$(awk -v s="$SPREAD" -v r="$RANDOM" 'BEGIN { printf "%.2f", s * r / 32767 }')"
    psql -X -h "$WORK" -p "$PORT" -U postgres -v n="$n" -v at="$JOIN" -v month="$MONTH" -f "$ROOT/scripts/load/launch-night-newcomer.sql" >"$WORK/n$n.out" 2>&1 ) &
done
for m in $(seq 1 "$OLD"); do
  ( sleep "$(awk -v s="$SPREAD" -v r="$RANDOM" 'BEGIN { printf "%.2f", s * r / 32767 }')"
    psql -X -h "$WORK" -p "$PORT" -U postgres -v m="$m" -v at="$JOIN" -v day="$DAY" -f "$ROOT/scripts/load/launch-night-member.sql" >"$WORK/m$m.out" 2>&1 ) &
done
wait
took=$(echo "$(date +%s.%N) - $start" | bc)
echo "Night of $DAY, joining at $JOIN: $NEW newcomers and $OLD members ticking, over ${SPREAD}s. Took ${took}s."
for step in place join focus starter covenant consent done today tomorrow; do
  echo "  newcomers, $step: $(grep -h '^RESULT' "$WORK"/n*.out | grep -c " $step=t\b\|^RESULT $step=t\b" || true) of $NEW"
done
echo "  members, tick: $(grep -h '^RESULT tick=t' "$WORK"/m*.out | wc -l) of $OLD"
echo "Slowest calls (ms): step, count, median, 95th, max"
cat "$WORK"/n*.out "$WORK"/m*.out | python3 -c '
import sys, collections
v = collections.defaultdict(list)
for line in sys.stdin:
    if line.startswith("TIME "):
        _, step, ms = line.split()[:3]
        if ms.lstrip("-").isdigit(): v[step].append(int(ms))
rows = []
for s, xs in v.items():
    xs.sort(); n = len(xs)
    rows.append((xs[-1], s, n, xs[(n - 1) // 2], xs[max(0, int(n * 0.95) - 1)]))
for mx, s, n, med, p95 in sorted(rows, reverse=True):
    print(f"  {s:<20} {n:5d} {med:6d} {p95:6d} {mx:6d}")
'
errors=$(grep -h 'ERROR' "$WORK"/n*.out "$WORK"/m*.out | sed -E 's/^psql:[^:]*:[0-9]+: //' | sort | uniq -c | sort -rn || true)
[ -n "$errors" ] && { echo "Errors (count, message):"; echo "$errors" | head -20; }

"${PSQL[@]}" -c "update public.memberships set created_at = '$JOIN' where user_id::text like '2b000000-%'" >/dev/null
# The 11pm close, as the cron job runs it (every minute since F-03), until nothing is left.
"${PSQL[@]}" -c "select set_config('wmt.test_now', '$CLOSE', false)" >/dev/null
for i in 1 2 3 4 5 6; do
  out=$(printf '%s\n' "select set_config('wmt.test_now', '$CLOSE', false) as n \\gset" "select clock_timestamp() as a \\gset" \
        "select private.close_due_days() || ' closed in ' || round(extract(epoch from clock_timestamp() - :'a'::timestamptz) * 1000) || ' ms';" \
        | "${PSQL[@]}" -At | tail -1)
  echo "  close run $i (the cron job runs every minute): $out"
  case "$out" in 0\ closed*) break;; esac
done
"${PSQL[@]}" -At <<SQL
select set_config('wmt.test_now', '$CLOSE', false);
select 'Night of $DAY, closed: ' || count(*) filter (where status::text <> 'open') || ' day results; newcomers marked missed: '
       || count(*) filter (where user_id::text like '2b000000-%' and status::text = 'missed') || '; members missed: '
       || count(*) filter (where user_id::text like '3c000000-%' and status::text = 'missed')
  from public.day_results where day = '$DAY';
SQL

# The first morning: each newcomer opens Today and ticks. That starts the trial.
for n in $(seq 1 "$NEW"); do
  cat > "$WORK/morning$n.sql" <<M
\set QUIET on
select set_config('wmt.test_now', '$MORNING', false) as t \gset
select set_config('request.jwt.claims', json_build_object('sub', '2b000000-0000-4000-8000-' || lpad('$n', 12, '0'), 'role', 'authenticated')::text, false) as c \gset
set role authenticated;
select (select t ->> 'id' from jsonb_array_elements(public.my_day((select id from public.spaces where slug = 'wmt')) -> 'tasks') t
         where t ->> 'title' = 'Read 2 pages of Qur''an' limit 1) as task \gset
select public.set_task_done(:'task'::uuid, '$FIRST', true, gen_random_uuid(), '$MORNING') is not null as ok \gset
\echo MORNING tick=:ok
M
  psql -X -h "$WORK" -p "$PORT" -U postgres -f "$WORK/morning$n.sql" >"$WORK/mo$n.out" 2>&1 &
done
wait
echo "First morning ($FIRST): $(grep -h '^MORNING tick=t' "$WORK"/mo*.out | wc -l) of $NEW newcomers had their action on Today and ticked it."
grep -h 'ERROR' "$WORK"/mo*.out | sed -E 's/^psql:[^:]*:[0-9]+: //' | sort | uniq -c | sort -rn | head -5 || true

# Who is left without something.
"${PSQL[@]}" -At <<SQL
select set_config('wmt.test_now', '$MORNING', false);
with n as (select id from auth.users where id::text like '2b000000-%')
select 'Without an active place in WMT: ' || count(*) filter (where not exists (select 1 from public.memberships m where m.user_id = n.id and m.status = 'active'))
    || '; without a trial after the first tick: ' || count(*) filter (where not exists (select 1 from public.subscriptions s where s.user_id = n.id and s.status::text = 'trialing'))
    || '; already in a family: ' || count(*) filter (where exists (select 1 from public.buddy_family_members f where f.user_id = n.id and f.left_on is null))
  from n;
SQL
"${PSQL[@]}" -At <<SQL
select set_config('wmt.test_now', '$MORNING', false);
select set_config('request.jwt.claims', '{"sub":"1a000000-0000-4000-8000-0000000000e2","role":"authenticated","aal":"aal2"}', false);
set role authenticated;
select 'On the admin''s Members list: ' || count(*) filter (where (r ->> 'user_id') like '2b000000-%') || ' newcomers; of them with no family: '
       || count(*) filter (where (r ->> 'user_id') like '2b000000-%' and coalesce(r ->> 'family_name', '') = '')
  from jsonb_array_elements(public.admin_members((select id from public.spaces where slug = 'wmt'))) r;
SQL
