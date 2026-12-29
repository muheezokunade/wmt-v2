-- LATE-FAST: on a copy of a seeded database (scripts/perf/run.sh with PERF_KEEP=1, Thursday's six in), make some ticks
-- arrive late, then compare missed_days_for_admin before and after 20270222997570, the whole answer, and time both.
-- psql -v update=/path/to/20270222997570_late_fast.sql -f late-fast-compare.sql
\set ON_ERROR_STOP on
select set_config('wmt.test_now', '2027-01-20 21:00+01', false);
set session_replication_role = replica;  -- test data only: the lock trigger would refuse these edits
-- 3 in 100 ticks reached us after their lock (a phone offline at night), 1 in 100 the next morning.
update public.task_days set synced_at = ticked_at + interval '4 hours' where abs(hashtext(mutation_id::text)) % 100 < 3;
update public.task_days set synced_at = ticked_at + interval '13 hours' where abs(hashtext(mutation_id::text)) % 100 = 3;
-- Some members live elsewhere, one where the clocks change; one space lock at 01:00 is tried below.
update public.profiles set time_zone = 'Europe/London' where id::text like '5f100000-%' and right(id::text, 2)::int % 7 = 1;
update public.profiles set time_zone = 'America/New_York' where id::text like '5f100000-%' and right(id::text, 2)::int % 7 = 2;
update public.space_settings set use_member_time_zone = true;
set session_replication_role = origin;
analyze public.task_days;
select set_config('request.jwt.claims', json_build_object('sub', '5f000000-0000-4000-8000-0000000000a1', 'role', 'authenticated')::text, false);
\timing on
create temp table before_23 as select public.missed_days_for_admin((select id from public.spaces where slug = 'wmt')) as a;
update public.space_settings set lock_time = '01:00';
create temp table before_01 as select public.missed_days_for_admin((select id from public.spaces where slug = 'wmt')) as a;
update public.space_settings set lock_time = '23:00';
\timing off
\i :update
\timing on
create temp table after_23 as select public.missed_days_for_admin((select id from public.spaces where slug = 'wmt')) as a;
update public.space_settings set lock_time = '01:00';
create temp table after_01 as select public.missed_days_for_admin((select id from public.spaces where slug = 'wmt')) as a;
\timing off
select (select a from before_23) = (select a from after_23) as same_at_23,
       (select a from before_01) = (select a from after_01) as same_at_01,
       jsonb_array_length((select a -> 'late' from after_23)) as late_rows_23,
       jsonb_array_length((select a -> 'late' from after_01)) as late_rows_01,
       md5((select a::text from after_23)) as md5_23;
