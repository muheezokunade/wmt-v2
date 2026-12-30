#!/usr/bin/env bash
# FRIDAY-CLOSE's own test (local): the walk on a made-up WMT, green; then once for each thing that can be broken, red each
# time with the right question answered "no". The walks run side by side, each on its own database (WALK_TEST_AT_ONCE, 4).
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
insert into kinds values (41, 'pause_ends_thursday', 'Africa/Lagos'), (42, 'pause_ends_friday', 'Africa/Lagos'), (43, 'no_goals', 'Africa/Lagos'),
  (44, 'december_dropped', 'Africa/Lagos'), (45, 'planned_none', 'Africa/Lagos'), (46, 'january_only', 'Africa/Lagos'),
  (47, 'not_started', 'Africa/Lagos'), (48, 'first_day_friday', 'Africa/Lagos');
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('fc000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.who(p text) returns uuid language sql as $$ select pg_temp.u(n) from kinds where k = p $$;
create temp table w as select id as s from public.spaces where slug = 'wmt';
insert into auth.users (id, email) select pg_temp.u(n), 'first-close-' || n || '@example.test' from kinds;
update public.profiles p set first_name = 'Member', time_zone = k.tz from kinds k where p.id = pg_temp.u(k.n);
insert into public.memberships (space_id, user_id, created_at, role)
select (select s from w), pg_temp.u(n), case when k = 'joins_friday' then timestamptz '2027-01-01 08:00+00'
                                                 when k = 'first_day_friday' then '2026-12-30 09:00+00' else '2026-12-01 09:00+00' end,
       (case when k in ('admin', 'owner') then k else 'member' end)::public.space_role
  from kinds;
update public.tasks set effective_from = case when owner_id = pg_temp.who('prayers_first_day') then date '2027-01-01'
                                              when owner_id = pg_temp.who('joins_friday') then date '2027-01-01'
                                              when owner_id = pg_temp.who('first_day_friday') then date '2026-12-31' else date '2026-12-02' end
 where space_id = (select s from w) and builtin is not null;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select gen_random_uuid(), (select s from w), pg_temp.u(n), m::date, 'faith'::public.pillar, 'Goal', 30, 'days'
  from kinds cross join (values ('2026-12-01'), ('2027-01-01')) mm(m) where k not in ('admin', 'owner', 'no_goals')
    -- December's only, so the app itself has to carry them into January. Two have January's only: they had nothing to carry.
    and (m = '2027-01-01') = (k in ('joins_friday', 'january_only', 'first_day_friday'));
insert into public.tasks (space_id, owner_id, goal_id, title, effective_from)
-- One of each member's own actions names a prayer, in the member's own words, as real ones do.
select g.space_id, g.owner_id, g.id, case x when 1 then 'Two pages after Fajr' else 'Action ' || x end, greatest(g.month, date '2026-12-02')
  from public.goals g cross join generate_series(1, 3) x where g.space_id = (select s from w);
update public.goals set dropped_from = '2026-12-20' where owner_id = pg_temp.who('december_dropped');
update public.tasks set effective_to = '2026-12-19' where owner_id = pg_temp.who('december_dropped') and builtin is null;
insert into private.month_plans (space_id, user_id, month, planned_at) values ((select s from w), pg_temp.who('planned_none'), '2027-01-01', '2026-12-28 09:00+00');
-- Someone who hasn't accepted the rules yet: their days don't count.
insert into private.rules_first (space_id, user_id, since) values ((select s from w), pg_temp.who('not_started'), '2026-12-01');
-- A newcomer whose practice ends on Thursday: their first day that counts is Friday, so they're told on Thursday evening that
-- "Tomorrow counts ... from Fajr" (NEWCOMERS).
insert into private.rules_first (space_id, user_id, since, first_day, counts_from)
values ((select s from w), pg_temp.who('first_day_friday'), '2026-12-30', '2026-12-31', '2027-01-01');
-- Their December, every day met up to Tuesday 29. Wednesday is still open, as it is in the copy taken on Wednesday
-- afternoon.
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, blocked)
select (select s from w), pg_temp.u(n), d::date, 'met', 8, 7, 87, false, false
  from kinds cross join generate_series(date '2026-12-02', date '2026-12-30', interval '1 day') d where k not in ('joins_friday', 'first_day_friday')
    and d::date < case when k = 'prayers_first_day' then date '2027-01-01' else date '2026-12-30' end;
select private.refresh_streak((select s from w), pg_temp.u(n)) is null from kinds where k not in ('joins_friday', 'first_day_friday');
-- A family of two, buddies.
insert into public.buddy_families (id, space_id, name) values ('fc000000-0000-4000-8000-0000000000f1', (select s from w), 'The Fajr family');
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
-- Two more pauses: one's last day is Thursday, so Friday is their first day back; the other's is Friday.
insert into public.pauses (space_id, user_id, start_day, end_day) values
  ((select s from w), pg_temp.who('pause_ends_thursday'), '2026-12-31', '2026-12-31'), ((select s from w), pg_temp.who('pause_ends_friday'), '2026-12-31', '2027-01-01');
insert into public.leave_days (space_id, user_id, day) values ((select s from w), pg_temp.who('on_leave'), '2027-01-01');
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.who('excused'), '2026-12-30', '2027-01-04');
SQL
}

out="$(mktemp -d)"
run_walk() {   # <label> [oneoff folder]: walks fc_walk_<label>, keeping its output in $out/<label>.md, its details in .txt and its exit code in .rc
  local conn="postgresql:///fc_walk_$1?$CONNQ"
  APP_URL="$conn" DB_URL="$conn" WALK_DETAILS_COPY="$out/$1.txt" bash "$here/first-close-walk.sh" "${2:-$oneoff}" > "$out/$1.md" 2>&1
  echo $? > "$out/$1.rc"
}

# The psql options as a connection string's query (host, port, user).
CONNQ=''; args=("$@"); i=0
while [ $i -lt ${#args[@]} ]; do
  case "${args[$i]}" in -h) CONNQ="${CONNQ}host=${args[$((i+1))]}&" ;; -p) CONNQ="${CONNQ}port=${args[$((i+1))]}&" ;; -U) CONNQ="${CONNQ}user=${args[$((i+1))]}&" ;; esac
  i=$((i + 2))
done
CONNQ="${CONNQ%&}"

drop_all() { for l in green $labels; do psql "${args[@]}" -Xq -d postgres -c "drop database if exists fc_walk_$l" >/dev/null 2>&1; done; }
trap 'drop_all; rm -rf "$out"' EXIT
labels='paused_missed names_prayer admin_sees new_rule_early no_result not_carried carried_late told_twice paused_told back_not_told friday_blocked buddy_told other_title'
drop_all
# One made-up WMT, copied for each walk.
psql "${args[@]}" -Xq -d postgres -c "create database fc_walk_green template $template" >/dev/null && seed "${args[@]}" -d fc_walk_green ||
  { echo 'not ok - the made-up WMT could not be made'; exit 1; }
for l in $labels; do psql "${args[@]}" -Xq -d postgres -c "create database fc_walk_$l template fc_walk_green" >/dev/null || exit 1; done
break_it() { psql "${args[@]}" -Xq -v ON_ERROR_STOP=1 -d "fc_walk_$1" -c "$2" >/dev/null || { echo "not ok - $1: could not break it"; exit 1; }; }

# What is broken in each, and the question that must say no.
break_it paused_missed "
  create function public.walk_test_break() returns trigger language plpgsql as \$\$
    begin if new.status = 'paused' then new.status := 'missed'; end if; return new; end \$\$;
  create trigger walk_test_break before insert or update on public.day_results for each row execute function public.walk_test_break();"
break_it names_prayer "
  create or replace function public.family_space(p_space uuid) returns jsonb language sql stable as \$\$ select jsonb_build_object('left', 'Isha') \$\$;"
# An admin's page of someone else's day shows the prayers, beside the member's own words that name one.
break_it admin_sees "
  do \$\$ declare d text := pg_get_functiondef((select oid from pg_proc where proname = 'missed_day_page')); n text;
  begin
    n := replace(d, 'and (v_own or not coalesce(v_apart and k.builtin is not null, false))', '');
    if n = d then raise exception 'nothing to break'; end if;
    execute n;
  end \$\$;"
break_it new_rule_early "
  create or replace function private.prayers_apart_on(p_space uuid, p_day date) returns boolean language sql stable security definer set search_path = ''
    as \$\$ select p_day >= date '2026-12-31' \$\$;"
break_it no_result "
  create function public.walk_test_break() returns trigger language plpgsql as \$\$
    begin if new.day = '2026-12-31' and new.user_id = 'fc000000-0000-4000-8000-000000000016' then return null; end if; return new; end \$\$;
  create trigger walk_test_break before insert on public.day_results for each row execute function public.walk_test_break();"
break_it not_carried "
  create or replace function private.goals_carry_for(p_space uuid, p_user uuid, p_month date) returns boolean language sql stable security definer set search_path = ''
    as \$\$ select p_user <> 'fc000000-0000-4000-8000-000000000016' \$\$;"
# Nobody's are carried from Thursday noon to Friday noon; the catch-up after it starts their actions on Saturday.
break_it carried_late "
  create or replace function private.goal_window_open(p_month date, p_user uuid default private.current_user_id()) returns boolean language sql stable
    security definer set search_path = '' as \$\$ select false \$\$;"
break_it told_twice "
  create function public.walk_test_break() returns trigger language plpgsql as \$\$
    begin insert into public.notifications (space_id, user_id, kind, title, body, url, dedupe_key, urgent)
          values (new.space_id, new.user_id, new.kind, new.title, new.body, new.url, new.dedupe_key || ':again', new.urgent); return null; end \$\$;
  create trigger walk_test_break after insert on public.notifications for each row
    when (new.dedupe_key = 'prayers-apart-day:2027-01-01') execute function public.walk_test_break();"
# A notice to a buddy names a prayer; and one with the newcomers' key that says something else. Both sent when the newcomer's is.
break_it buddy_told "
  create function public.walk_test_break() returns trigger language plpgsql as \$\$
    begin insert into public.notifications (space_id, user_id, kind, title, body, url, dedupe_key, urgent)
          values (new.space_id, 'fc000000-0000-4000-8000-000000000013', 'system', 'About your buddy', 'Asr is still open today.', '/buddy', 'walk-test:1', false); return null; end \$\$;
  create trigger walk_test_break after insert on public.notifications for each row
    when (new.dedupe_key = 'firstday:2027-01-01') execute function public.walk_test_break();"
break_it other_title "
  create function public.walk_test_break() returns trigger language plpgsql as \$\$
    begin new.title := 'A new notice'; return new; end \$\$;
  create trigger walk_test_break before insert on public.notifications for each row
    when (new.dedupe_key = 'firstday:2027-01-01') execute function public.walk_test_break();"
# Nobody can tick on Friday: every answer can still be yes, but Friday was hardly tested.
break_it friday_blocked "
  create function public.walk_test_break() returns trigger language plpgsql as \$\$
    begin if new.day = '2027-01-01' then raise exception 'ticking_blocked' using errcode = 'P0001'; end if; return new; end \$\$;
  create trigger walk_test_break before insert on public.task_days for each row execute function public.walk_test_break();"
mkdir "$out/told" "$out/left_out"; cp "$oneoff"/prayers-apart-*.sql "$out/told"; cp "$oneoff"/prayers-apart-*.sql "$out/left_out"
sed -i 's/^    where not t\.paused;/    where true;/' "$out/told/prayers-apart-eve.sql"
sed -i "s/^    where not t\.paused;/    where not t.paused and right(t.user_id::text, 2) <> '41';/" "$out/left_out/prayers-apart-eve.sql"
for d in told left_out; do cmp -s "$oneoff/prayers-apart-eve.sql" "$out/$d/prayers-apart-eve.sql" && { echo "not ok - $d: the evening script was not changed"; exit 1; }; done

for l in green $labels; do
  case "$l" in paused_told) o="$out/told" ;; back_not_told) o="$out/left_out" ;; *) o="$oneoff" ;; esac
  run_walk "$l" "$o" &
  while [ "$(jobs -rp | wc -l)" -ge "${WALK_TEST_AT_ONCE:-4}" ]; do wait -n; done
done
wait

# 1. Green, every question a yes with somebody in the case it asks about.
[ "$(cat "$out/green.rc")" = 0 ]; ok $? 'the walk on the made-up WMT is green'
for n in 1 2 3 4 5 6 7 8 9; do grep -Eq "^\| $n \| .* \| yes \|" "$out/green.md"; ok $? "question $n: yes"; done
grep -Eq '^\| [a-z0-9-]+ \| 0 \|' "$out/green.md"; [ $? = 1 ]; ok $? 'every job ran at least once'
grep -q 'failed' "$out/green.md"; [ $? = 1 ]; ok $? 'no job failed'
grep -Eq 'fc000000|example\.test' <(sed '/BEGIN CMS/,/END CMS/d' "$out/green.md"); [ $? = 1 ]; ok $? 'no id, email or name outside the encrypted part'
grep -q 'Every kind of day reached Friday.s close: yes' "$out/green.md"; ok $? 'every kind of day reached Friday'"'"'s close'
grep -q 'BEGIN CMS' "$out/green.md"; ok $? 'the details are there, encrypted'
grep -Eiq '[0-9]+ (active )?members?\b' <(sed '/BEGIN CMS/,/END CMS/d' "$out/green.md"); [ $? = 1 ]; ok $? 'no number of members outside the encrypted part'

grep -q '^system | - | Tomorrow counts | 1$' <(sed 's/^ *//; s/  */ /g' "$out/green.txt"); ok $? 'the newcomer was told their first day is tomorrow, and question 6 is still yes'

# 2. Red, one thing broken each time.
red() {   # <label> <question> <what>
  [ "$(cat "$out/$1.rc")" = 1 ]; ok $? "$3: the walk is red"
  grep -Eq "^\| $2 \| .* \| \*\*no\*\* \|" "$out/$1.md"; ok $? "$3: question $2 says no"
}
red paused_missed 3 'a paused day stored as missed'
red names_prayer 6 'the family page names a prayer'
red admin_sees 6 'an admin shown someone'"'"'s prayers'
red new_rule_early 7 'Thursday closed by the new rule'
red no_result 7 'no result for one member on Thursday'
red not_carried 8 'one member'"'"'s goals not carried'
red carried_late 8 'goals carried only on Friday afternoon'
red told_twice 9 'the Friday notice sent twice'
red buddy_told 6 'a notice to a buddy names a prayer'
grep -q '| system | - | About your buddy$' <(sed 's/^ *//; s/  */ /g' "$out/buddy_told.txt"); ok $? 'a notice to a buddy names a prayer: the details give its title'
grep -Eq 'Asr is still open' "$out/buddy_told.txt"; [ $? = 1 ]; ok $? 'a notice to a buddy names a prayer: the details never give its words'
red other_title 6 'the newcomers'"'"' key on a notice with another title'
red paused_told 9 'the evening notice sent to someone paused on Friday'
red back_not_told 9 'the evening notice missing for someone back on Friday'
[ "$(cat "$out/friday_blocked.rc")" = 1 ]; ok $? 'nobody could tick on Friday: the walk is red'
grep -Eq 'reached Friday.s close: \*\*no\*\*' "$out/friday_blocked.md"; ok $? 'nobody could tick on Friday: it says why'
[ "$(grep -Ec '^\| [1-9] \| .* \| yes' "$out/friday_blocked.md")" = 9 ]; ok $? 'nobody could tick on Friday: the nine answers alone would have been yes'

[ -z "${WALK_TEST_KEEP:-}" ] || cp "$out"/*.md "$out"/*.txt "$WALK_TEST_KEEP"/
echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
