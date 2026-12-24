#!/usr/bin/env bash
# NEWCOMER-OLD-EMAIL: runs the move's own steps (move-steps.sql) on a LOCAL database with every update in place, for three
# made-up people, then takes it all back. Never a real database.
#   N joined v2 as a newcomer on 30 Dec with their old account's email, planned January there, and is on free days.
#   F is moved for the first time. Their January is the old app's, as before.
#   D joined on 30 Dec and set a goal for December only. The app had carried it into January by midnight.
#   E is the same, but the app hadn't got to it yet.
#   A joined too and ticked a prayer, but set no goal in v2: their old goals still come, and their free days end the same way.
# TEST_DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres bash scripts/migration/own-v2-days.test.sh
set -euo pipefail
cd "$(dirname "$0")"
case "${TEST_DB_URL:?TEST_DB_URL is needed}" in *@127.0.0.1:*|*@localhost:*) ;; *) echo "A local database only." >&2; exit 1 ;; esac
out=$(psql "$TEST_DB_URL" -X -qAt -v ON_ERROR_STOP=1 -v cutover=2027-01-01 -v moved_before=2027-01-01 -v families= <<'SQL' 2>&1
begin;
select set_config('wmt.test_now', '2026-12-31 23:25+00', true) \gset ignored_
create temp table who (k text, uid uuid, old uuid, email text);
insert into who select k, ('7a000000-0000-4000-8000-0000000000' || k || '1')::uuid, ('7a000000-0000-4000-8000-0000000000' || k || '2')::uuid,
                       'own-days-' || k || '@example.test' from unnest(array['a', 'c', 'd', 'e', 'f']) k;   -- c is N
insert into auth.users (id, email) select uid, email from who;
insert into public.profiles (id) select uid from who on conflict do nothing;
insert into public.memberships (space_id, user_id, role) select s.id, uid, 'member' from who, public.spaces s where s.slug = 'wmt'
  on conflict (user_id, space_id) do update set status = 'active';
-- N's own January, and their free days.
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit, position, created_at)
  select '7a000000-0000-4000-8000-0000000000e1', s.id, uid, '2027-01-01', 'faith', 'My own January', 31, 'days', 0, now() - interval '1 day'
    from who, public.spaces s where s.slug = 'wmt' and k = 'c';
insert into public.tasks (space_id, owner_id, goal_id, title, schedule, anchor, effective_from, created_at)
  select space_id, owner_id, id, 'My own action', 'daily', 'evening', '2027-01-01', now() - interval '1 day' from public.goals where id = '7a000000-0000-4000-8000-0000000000e1';
-- D's own December goal, and its January copy, made by the app's own carry-over.
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit, position, created_at)
  select ('7a000000-0000-4000-8000-0000000000e' || case k when 'd' then 2 else 3 end)::uuid, s.id, uid, '2026-12-01', 'faith', 'My December', 2, 'days', 0, now() - interval '1 day'
    from who, public.spaces s where s.slug = 'wmt' and k in ('d', 'e');
insert into public.tasks (space_id, owner_id, goal_id, title, schedule, anchor, effective_from, effective_to, created_at)
  select space_id, owner_id, id, 'My December action', 'daily', 'evening', '2026-12-30', '2026-12-31', now() - interval '1 day' from public.goals where title = 'My December' and owner_id in (select uid from who);
select private.carry_goals(s.id, uid, '2026-12-01', '2027-01-01', '2027-01-01') as carried from who, public.spaces s where s.slug = 'wmt' and k = 'd' \gset ignored_
insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at)
  select s.id, uid, (select id from public.member_plans p where p.space_id = s.id order by p.id limit 1), 'trialing', '2027-01-09 09:00+00'
    from who, public.spaces s where s.slug = 'wmt' and k in ('a', 'c');
-- A's tick on Fajr on 31 Dec, sent that evening.
insert into public.tasks (space_id, owner_id, title, schedule, anchor, builtin, effective_from)
  select s.id, uid, 'Fajr', 'daily', 'after_fajr', 'fajr', '2026-12-30' from who, public.spaces s where s.slug = 'wmt' and k = 'a'
     and not exists (select 1 from public.tasks t where t.owner_id = uid and t.builtin = 'fajr');
select set_config('wmt.test_now', '2026-12-31 19:00+00', true) \gset ignored_
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, synced_at, mutation_id)
  select space_id, id, owner_id, '2026-12-31', true, '2026-12-31 19:00+00', now() - interval '1 hour', gen_random_uuid()
    from public.tasks t join who on uid = owner_id where k = 'a' and builtin = 'fajr';
select set_config('wmt.test_now', '2026-12-31 23:25+00', true) \gset ignored_
-- The old app: a goal with no end, January's own goal, and January paid.
insert into migration.old_users (id, email, is_active) select old, email, true from who;
insert into migration.old_user_profiles (user_id, display_name, gender) select old, 'Made up', 'male' from who;
insert into migration.old_goals (id, user_id, pillar, text, schedule, start_date, end_date, non_negotiable)
  select gen_random_uuid(), old, g.pillar, g.t, '{}', g.s, null, g.must from who, (values ('Learning', 'Old: read', '2026-12-01'::date, true), ('Health', 'Old: gym', '2027-01-01', true)) g(pillar, t, s, must);
insert into migration.old_membership_payments (id, user_id, month_start, amount, confirmed, confirmed_at)
  select gen_random_uuid(), old, '2027-01-01', 5000, true, '2026-12-31 10:00+00' from who;
insert into migration.old_streaks (user_id, streak_days, as_of) select old, 0, '2026-12-31' from who;
create temp table scope_old (id uuid primary key, email text not null);
insert into scope_old select old, email from who;
create function pg_temp.has(p text) returns text language sql as $$
  select coalesce((select string_agg(t.title, ', ' order by t.title) from public.tasks t join who on who.uid = t.owner_id
    where who.k = p and t.builtin is null and t.effective_from <= '2027-01-02' and (t.effective_to is null or t.effective_to >= '2027-01-02')), 'nothing') $$;
create function pg_temp.goals(p text) returns text language sql as $$
  select coalesce((select string_agg(g.title, ', ' order by g.title) from public.goals g join who on who.uid = g.owner_id
    where who.k = p and g.month = '2027-01-01' and g.dropped_from is null), 'none') $$;
create function pg_temp.off(p text) returns text language sql as $$
  select coalesce((select string_agg(l.day || ' ' || l.given, ', ' order by l.day) from public.leave_days l where l.user_id = (select uid from who where k = p) and l.status = 'booked'), 'none') $$;
create function pg_temp.fee(p text) returns text language sql as $$
  select coalesce((select string_agg(s.status || ' until ' || to_char(coalesce(s.current_period_end, s.trial_ends_at) at time zone 'Africa/Lagos', 'YYYY-MM-DD'), ', ')
    from public.subscriptions s join who on who.uid = s.user_id where who.k = p), 'none') $$;

\ir move-steps.sql
select 'N does|' || pg_temp.has('c');
select 'N goals|' || pg_temp.goals('c');
select 'N fee|' || pg_temp.fee('c');
select k || ' day off|' || pg_temp.off(k) from who where k in ('a', 'c', 'd', 'f') order by k;
select 'F does|' || pg_temp.has('f');
select 'F fee|' || pg_temp.fee('f');
select 'A does|' || pg_temp.has('a');
select 'A ticks kept|' || count(*) from public.task_days d join who on who.uid = d.owner_id where k = 'a' and d.day = '2026-12-31' and d.done;
select 'A fee|' || pg_temp.fee('a');
select 'D does|' || pg_temp.has('d');
select 'December into January for D|' || private.carry_goals((select id from public.spaces where slug = 'wmt'), uid, '2026-12-01', '2027-01-01', '2027-01-01') from who where k = 'd';
select 'D goals|' || pg_temp.goals('d');
select 'E does|' || pg_temp.has('e');
select 'E goals|' || pg_temp.goals('e');
select 'December into January for N|' || private.carry_goals((select id from public.spaces where slug = 'wmt'), uid, '2026-12-01', '2027-01-01', '2027-01-01') from who where k = 'c';

-- The next day F adds an action of their own, and the move is run again: F's moved actions stay.
insert into public.tasks (space_id, owner_id, goal_id, title, schedule, anchor, effective_from, created_at)
  select g.space_id, g.owner_id, g.id, 'F''s new action', 'daily', 'evening', '2027-01-02', now() + interval '1 day'
    from public.goals g join who on who.uid = g.owner_id where k = 'f' and g.month = '2027-01-01' order by g.title limit 1;
\ir move-steps.sql
select 'N does, again|' || pg_temp.has('c');
select 'N fee, again|' || pg_temp.fee('c');
select 'F day off, again|' || pg_temp.off('f');
select 'N day off, again|' || pg_temp.off('c');
select 'F does, again|' || pg_temp.has('f');
rollback;
SQL
) || { echo "$out"; echo "not ok - the move's steps stopped"; exit 1; }
fail=0
t() { local got; got=$(sed -n "s/^$1|//p" <<<"$out"); if [ "$got" = "$2" ]; then echo "ok - $1: $2"; else echo "not ok - $1: got '$got', want '$2'"; fail=1; fi; }
t 'N does' 'My own action'
t 'N goals' 'My own January'
t 'N fee' 'active until 2027-02-01'
# DAY-1-JAN: the 1st is a day off for people who first hear about v2 that morning, not for those who had planned here.
t 'f day off' '2027-01-01 move'
t 'a day off' '2027-01-01 move'
t 'c day off' 'none'
t 'd day off' 'none'
t 'F does' 'Old: gym, Old: read'
t 'F fee' 'active until 2027-02-01'
t 'A does' 'Old: gym, Old: read'
t 'A ticks kept' '1'
t 'A fee' 'active until 2027-02-01'
t 'December into January for N' '0'
t 'D does' 'My December action'
t 'December into January for D' '0'
t 'D goals' 'My December'
t 'E does' 'My December action'
t 'E goals' 'My December'
t 'N does, again' 'My own action'
t 'N fee, again' 'active until 2027-02-01'
t 'F day off, again' '2027-01-01 move'
t 'N day off, again' 'none'
t 'F does, again' "F's new action, Old: gym, Old: read"
exit $fail
