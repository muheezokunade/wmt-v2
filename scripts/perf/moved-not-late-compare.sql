-- MOVED-NOT-LATE: on a copy of a seeded database with LATE-FAST in (scripts/perf/run.sh with PERF_KEEP=1, Thursday's six,
-- 20270222997570), move three in ten members on 20 December (their ticks before then become the move's copies: an old
-- check-in each, the move's mutation id, synced_at the moment of the move), make 3% of everyone's ticks arrive late, then
-- the Missed days page before and after 20270222997580: times, and the answers compared.
-- psql -v update=/path/to/20270222997580_moved_not_late.sql -f moved-not-late-compare.sql
\set ON_ERROR_STOP on
select set_config('wmt.test_now', '2027-01-20 21:00+01', false) \g /dev/null
select id as space from public.spaces where slug = 'wmt' \gset
create temp table moved as
select m.user_id, gen_random_uuid() as old_id from public.memberships m
 where m.space_id = :'space' and m.role = 'member' and abs(hashtext(m.user_id::text)) % 10 < 3;
insert into migration.id_map (old_table, old_id, new_id, moved_at) select 'users', old_id::text, user_id, '2026-12-20 23:00+01' from moved;
set session_replication_role = replica;  -- test data only, as the move and late phones would leave it
create temp table copies as
select t.task_id, t.day, gen_random_uuid() as checkin, mv.old_id, t.ticked_at
from public.task_days t join moved mv on mv.user_id = t.owner_id where t.day < '2026-12-20';
insert into migration.old_checkins (id, goal_id, user_id, date, completed, updated_at)
select checkin, gen_random_uuid(), old_id, day, true, ticked_at from copies;
update public.task_days t set mutation_id = migration.stable_uuid('checkin:' || c.checkin), synced_at = '2026-12-20 23:00+01'
  from copies c where c.task_id = t.task_id and c.day = t.day;
-- 3 in 100 of the other ticks reached us after their lock.
update public.task_days set synced_at = ticked_at + interval '4 hours'
 where abs(hashtext(mutation_id::text)) % 100 < 3 and synced_at <> '2026-12-20 23:00+01';
set session_replication_role = origin;
analyze;
select set_config('request.jwt.claims', json_build_object('sub', '5f000000-0000-4000-8000-0000000000a1', 'role', 'authenticated')::text, false) \g /dev/null
select count(*) as moved_members, (select count(*) from copies) as copied_ticks from moved;
\timing on
create temp table before as select public.missed_days_for_admin(:'space') as a;
select public.missed_days_for_admin(:'space') is not null as again \g /dev/null
select public.missed_days_for_admin(:'space') is not null as again \g /dev/null
\timing off
\i :update
\timing on
create temp table after as select public.missed_days_for_admin(:'space') as a;
select public.missed_days_for_admin(:'space') is not null as again \g /dev/null
select public.missed_days_for_admin(:'space') is not null as again \g /dev/null
\timing off
-- Before: every late day; after: the same, less the days whose late ticks were all the move's copies.
create temp table bl as select x from before, jsonb_array_elements(a -> 'late') x;
create temp table al as select x from after, jsonb_array_elements(a -> 'late') x;
select (select count(*) from bl) as late_days_before, (select count(*) from al) as late_days_after,
       (select count(*) from bl where (x #>> '{member,id}')::uuid in (select user_id from moved) and (x ->> 'day')::date < '2026-12-20')
         as before_moved_before_the_move,
       (select count(*) from al where (x #>> '{member,id}')::uuid in (select user_id from moved) and (x ->> 'day')::date < '2026-12-20')
         as after_moved_before_the_move,
       (select count(*) from bl where not ((x #>> '{member,id}')::uuid in (select user_id from moved) and (x ->> 'day')::date < '2026-12-20'))
         as before_everything_else,
       (select jsonb_agg(x order by x::text) from bl where not ((x #>> '{member,id}')::uuid in (select user_id from moved) and (x ->> 'day')::date < '2026-12-20'))
         = (select jsonb_agg(x order by x::text) from al) as everything_else_the_same,
       (select a -> 'missed' from before) = (select a -> 'missed' from after) as missed_the_same,
       (select a -> 'undone' from before) = (select a -> 'undone' from after) as undone_the_same;
