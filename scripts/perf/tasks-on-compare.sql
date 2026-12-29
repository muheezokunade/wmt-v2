-- TASKS-ON-FAST: on a copy of a seeded database (scripts/perf/run.sh with PERF_KEEP=1, Thursday's six in), add members
-- with an excused period, a partial pause, both, ones that start or end on a day, a full pause and a pause of prayers;
-- then private.tasks_on for every member and every day of the 90, before and after 20270223025000, compared whole.
-- psql -v update=/path/to/20270223025000_tasks_on_fast.sql -f tasks-on-compare.sql
\set ON_ERROR_STOP on
select set_config('wmt.test_now', '2027-01-20 21:00+01', false) \g /dev/null
select id as space from public.spaces where slug = 'wmt' \gset
-- Six cases, 11 to 16, each a sister (excused periods are for sisters): members 12, 14, 16, 18, 20 and 22.
create temp table m as select n, ('5f100000-0000-4000-8000-' || lpad((2 * n - 10)::text, 12, '0'))::uuid as u from generate_series(11, 16) n;
-- Two of each one's January actions can be excused (a built-in prayer can't be: tasks_excused_check).
update public.tasks t set excused = true
 where t.owner_id in (select u from m)
   and t.id in (select id from public.tasks x where x.owner_id = t.owner_id and x.builtin is null
                 and x.effective_from >= '2027-01-01' order by x.title limit 2);
set session_replication_role = replica;  -- test data only, written as the app would leave it
-- 11: excused 5 to 12 January.  13: excused 8 to 20 January, and a partial pause 10 to 14.
-- 14: excused from the 10th, ended early on the 15th; a one-day partial pause on the 15th.
insert into public.excused_periods (user_id, starts_on, ends_on, ended_early_on) values
  ((select u from m where n = 11), '2027-01-05', '2027-01-13', null),
  ((select u from m where n = 13), '2027-01-08', '2027-01-21', null),
  ((select u from m where n = 14), '2027-01-10', '2027-01-18', '2027-01-15');
-- 12: a partial pause of two actions 8 to 14 January.  16: a partial pause of her five prayers 3 to 6 January.
insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, series_ids, reason, status, effective_from)
select :'space', u, s, e, false,
       (select array_agg(series_id) from (select series_id from public.tasks x where x.owner_id = m.u
          and (case when n = 16 then x.builtin in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha') else x.builtin is null and x.effective_from >= '2027-01-01' end)
          order by x.title limit case when n = 16 then 5 else 2 end) y),
       'Made-up reason for the comparison', 'approved', s
from m cross join lateral (values
  (case n when 12 then date '2027-01-08' when 13 then date '2027-01-10' when 14 then date '2027-01-15' when 16 then date '2027-01-03' end,
   case n when 12 then date '2027-01-14' when 13 then date '2027-01-14' when 14 then date '2027-01-15' when 16 then date '2027-01-06' end)) d(s, e)
where n in (12, 13, 14, 16);
-- 15: a full pause 3 to 9 January (all actions), and one waiting that was never approved.
insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, series_ids, reason, status, effective_from)
values (:'space', (select u from m where n = 15), '2027-01-03', '2027-01-09', true, '{}'::uuid[], 'Made-up reason for the comparison', 'approved', '2027-01-03'),
       (:'space', (select u from m where n = 15), '2027-01-15', '2027-01-17', false,
        (select array_agg(series_id) from (select series_id from public.tasks where owner_id = (select u from m where n = 15) and builtin is null limit 2) y),
        'Made-up reason for the comparison', 'waiting', null);
insert into public.pauses (space_id, user_id, start_day, end_day) values (:'space', (select u from m where n = 15), '2027-01-03', '2027-01-09');
set session_replication_role = origin;
analyze;

create temp table days as select d::date as day from generate_series(date '2026-10-21', date '2027-01-20', interval '1 day') d;
create temp table who as select user_id from public.memberships where space_id = :'space';
\timing on
create temp table before as
select w.user_id, d.day, (select array_agg(t.id order by t.id) from private.tasks_on(:'space', w.user_id, d.day) t) as ids
from who w cross join days d;
\timing off
\i :update
\timing on
create temp table after as
select w.user_id, d.day, (select array_agg(t.id order by t.id) from private.tasks_on(:'space', w.user_id, d.day) t) as ids
from who w cross join days d;
\timing off
select count(*) as member_days,
       count(*) filter (where b.ids is not distinct from a.ids) as same,
       count(*) filter (where b.ids is distinct from a.ids) as different
from before b join after a using (user_id, day);
-- The special members: actions on a day, before = after, and how many days something was set aside for them.
select m.n, count(*) filter (where b.ids is distinct from a.ids) as different,
       count(*) filter (where cardinality(coalesce(b.ids, '{}')) < (select max(cardinality(coalesce(x.ids, '{}'))) from before x
                                                                     where x.user_id = m.u and date_trunc('month', x.day) = date_trunc('month', b.day))) as days_with_fewer
from m join before b on b.user_id = m.u join after a on a.user_id = b.user_id and a.day = b.day
group by m.n order by m.n;
