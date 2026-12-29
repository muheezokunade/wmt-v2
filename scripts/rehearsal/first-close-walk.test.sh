#!/usr/bin/env bash
# FRIDAY-CLOSE's own test (local): the walk on a made-up WMT, green; then twice more with one thing broken, red each time
# with the right question answered "no".
#
#   scripts/rehearsal/first-close-walk.test.sh <template-db> <oneoff-folder> [psql connection options...]
#
# <template-db> is a local database with every update the walk is for (PRAYERS-APART 20270222997500 and after), its WMT
# Space empty, and cron.job holding the jobs (a stub that records cron.schedule, as pg_cron does). <oneoff-folder> holds
# prayers-apart-date.sql and prayers-apart-eve.sql. Made-up people only: ids fc000000-…, emails @example.test.
#   e.g. scripts/rehearsal/first-close-walk.test.sh fc_sj ../release/scripts/oneoff -h /tmp -p 55462 -U postgres
set -uo pipefail
template="${1:?template database}"; oneoff="${2:?oneoff folder}"; shift 2
here="$(cd "$(dirname "$0")" && pwd)"
pass=0; fail=0
ok() { if [ "$1" = 0 ]; then pass=$((pass + 1)); echo "ok - $2"; else fail=$((fail + 1)); echo "not ok - $2"; fi; }

seed() {
  psql "$@" -Xq -v ON_ERROR_STOP=1 -o /dev/null <<'SQL'
set client_min_messages = warning;
select set_config('wmt.test_now', '2026-12-01 09:00+00', false) is null;
create temp table kinds (n int, k text, tz text);
insert into kinds values
  (1, 'lagos', 'Africa/Lagos'), (2, 'kuala_lumpur', 'Asia/Kuala_Lumpur'), (3, 'london', 'Europe/London'),
  (4, 'new_york', 'America/New_York'), (5, 'honolulu', 'Pacific/Honolulu'), (6, 'kiritimati', 'Pacific/Kiritimati'),
  (7, 'paused', 'Africa/Lagos'), (8, 'on_leave', 'Africa/Lagos'), (9, 'excused', 'Africa/Lagos'),
  (10, 'prayers_first_day', 'Africa/Lagos'), (11, 'joins_friday', 'Africa/Lagos'), (12, 'family_a', 'Africa/Lagos'),
  (13, 'family_b', 'Africa/Lagos'), (14, 'admin', 'Africa/Lagos'), (15, 'owner', 'Africa/Lagos');
insert into kinds select n, 'ordinary_' || n, 'Africa/Lagos' from generate_series(16, 40) n;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('fc000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.who(p text) returns uuid language sql as $$ select pg_temp.u(n) from kinds where k = p $$;
create temp table w as select id as s from public.spaces where slug = 'wmt';
insert into auth.users (id, email) select pg_temp.u(n), 'first-close-' || n || '@example.test' from kinds;
update public.profiles p set first_name = 'Member', time_zone = k.tz from kinds k where p.id = pg_temp.u(k.n);
insert into public.memberships (space_id, user_id, created_at, role)
select (select s from w), pg_temp.u(n), case when k = 'joins_friday' then timestamptz '2027-01-01 08:00+00' else '2026-12-01 09:00+00' end,
       (case when k in ('admin', 'owner') then k else 'member' end)::public.space_role
  from kinds;
update public.tasks set effective_from = case when owner_id = pg_temp.who('prayers_first_day') then date '2027-01-01'
                                              when owner_id = pg_temp.who('joins_friday') then date '2027-01-01' else date '2026-12-02' end
 where space_id = (select s from w) and builtin is not null;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select gen_random_uuid(), (select s from w), pg_temp.u(n), m::date, 'faith'::public.pillar, 'Goal', 30, 'days'
  from kinds cross join (values ('2026-12-01'), ('2027-01-01')) mm(m) where k not in ('admin', 'owner');
insert into public.tasks (space_id, owner_id, goal_id, title, effective_from)
select g.space_id, g.owner_id, g.id, 'Action ' || x, greatest(g.month, date '2026-12-02')
  from public.goals g cross join generate_series(1, 3) x where g.space_id = (select s from w);
-- Their December, closed: every day met, as on staging (so the walk closes the days it's about, not a month).
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, blocked)
select (select s from w), pg_temp.u(n), d::date, 'met', 8, 7, 87, false, false
  from kinds cross join generate_series(date '2026-12-02', date '2026-12-30', interval '1 day') d where k <> 'joins_friday'
    and d::date < case when k = 'prayers_first_day' then date '2027-01-01' else date '2026-12-31' end;
select private.refresh_streak((select s from w), pg_temp.u(n)) is null from kinds where k <> 'joins_friday';
-- A family of two, buddies.
insert into public.buddy_families (id, space_id, name) values ('fc000000-0000-4000-8000-0000000000f1', (select s from w), 'Made-up');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select (select s from w), 'fc000000-0000-4000-8000-0000000000f1', pg_temp.who(k), '2026-12-02' from kinds where k in ('family_a', 'family_b');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
values ((select s from w), 'fc000000-0000-4000-8000-0000000000f1', pg_temp.who('family_a'), pg_temp.who('family_b'), 'buddy', '2026-12-02');
-- A pause over both days (made by an admin, through the app), a day of leave on Friday, excused days over both.
select set_config('wmt.test_now', '2026-12-29 09:00+00', false) is null;
select set_config('request.jwt.claims', json_build_object('sub', 'fc000000-0000-4000-8000-000000000014', 'role', 'authenticated')::text, false) is null;
set role authenticated;
select public.admin_create_pause((select id from public.spaces where slug = 'wmt'), 'fc000000-0000-4000-8000-000000000007',
                                 '2026-12-31', '2027-01-02', true, '{}', 'A made-up reason for the walk.') is not null;
reset role;
insert into public.leave_days (space_id, user_id, day) values ((select s from w), pg_temp.who('on_leave'), '2027-01-01');
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.who('excused'), '2026-12-30', '2027-01-04');
SQL
}

run_walk() {   # <db> <label>: runs the walk, keeps its output in /tmp/first-close-<label>.md, returns its exit code
  local db="$1" label="$2" conn
  conn="postgresql:///$db?$(printf '%s' "$CONNQ")"
  APP_URL="$conn" DB_URL="$conn" bash "$here/first-close-walk.sh" "$oneoff" > "/tmp/first-close-$label.md" 2>&1
}

# The psql options as a connection string's query (host, port, user).
CONNQ=''; args=("$@"); i=0
while [ $i -lt ${#args[@]} ]; do
  case "${args[$i]}" in -h) CONNQ="${CONNQ}host=${args[$((i+1))]}&" ;; -p) CONNQ="${CONNQ}port=${args[$((i+1))]}&" ;; -U) CONNQ="${CONNQ}user=${args[$((i+1))]}&" ;; esac
  i=$((i + 2))
done
CONNQ="${CONNQ%&}"

mk() { local db="$1"; shift; psql "$@" -Xq -d postgres -c "drop database if exists $db" -c "create database $db template $template" >/dev/null && seed "$@" -d "$db"; }

# 1. Green.
mk fc_walk_green "$@" || { echo 'not ok - the made-up WMT could not be made'; exit 1; }
run_walk fc_walk_green green; st=$?
ok "$st" 'the walk on the made-up WMT is green'
for n in 1 2 3 4 5 6; do grep -Eq "^\| $n \| .* \| yes" /tmp/first-close-green.md; ok $? "question $n: yes"; done
grep -Eq '^\| [a-z0-9-]+ \| 0 \|' /tmp/first-close-green.md; [ $? = 1 ]; ok $? 'every job ran at least once'
grep -q 'failed' /tmp/first-close-green.md; [ $? = 1 ]; ok $? 'no job failed'
grep -Eq 'fc000000|example\.test' <(sed '/BEGIN CMS/,/END CMS/d' /tmp/first-close-green.md); [ $? = 1 ]; ok $? 'no id, email or name outside the encrypted part'
grep -q 'BEGIN CMS' /tmp/first-close-green.md; ok $? 'the details are there, encrypted'

# 2. Red: a paused member's day stored as missed (a trigger turns it), so question 3 says no.
mk fc_walk_red3 "$@" && psql "$@" -Xq -d fc_walk_red3 -c "
  create function public.walk_test_break() returns trigger language plpgsql as \$\$
    begin if new.status = 'paused' then new.status := 'missed'; end if; return new; end \$\$;
  create trigger walk_test_break before insert or update on public.day_results for each row execute function public.walk_test_break();"
run_walk fc_walk_red3 red3; st=$?
[ "$st" = 1 ]; ok $? 'broken close: the walk is red'
grep -Eq '^\| 3 \| .* \| \*\*no\*\* \|' /tmp/first-close-red3.md; ok $? 'broken close: question 3 says no'

# 3. Red: the family page names a prayer, so question 6 says no.
mk fc_walk_red6 "$@" && psql "$@" -Xq -d fc_walk_red6 -c "
  create or replace function public.family_space(p_space uuid) returns jsonb language sql stable as \$\$ select jsonb_build_object('left', 'Isha') \$\$;"
run_walk fc_walk_red6 red6; st=$?
[ "$st" = 1 ]; ok $? 'family page naming a prayer: the walk is red'
grep -Eq '^\| 6 \| .* \| \*\*no\*\* \|' /tmp/first-close-red6.md; ok $? 'family page naming a prayer: question 6 says no'

for db in fc_walk_green fc_walk_red3 fc_walk_red6; do psql "$@" -Xq -d postgres -c "drop database if exists $db" >/dev/null; done
echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
