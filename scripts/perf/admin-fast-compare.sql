-- ADMIN-FAST: on a copy of a seeded database (scripts/perf/run.sh with PERF_KEEP=1; Thursday's six, LATE-FAST,
-- MOVED-NOT-LATE and TASKS-ON-FAST in), add the awkward cases, then compare the Members list and the waiting list whole,
-- before and after 20270223026000, and every member's date, family and buddy against the one-member functions. Times too.
-- psql -v update=/path/to/20270223026000_admin_fast.sql -f admin-fast-compare.sql
\set ON_ERROR_STOP on
select set_config('wmt.test_now', '2027-01-20 21:00+01', false) \g /dev/null
select id as space from public.spaces where slug = 'wmt' \gset
set session_replication_role = replica;  -- test data only
-- Members in other zones, one whose move to London is done, one whose move to New York starts tomorrow.
update public.space_settings set use_member_time_zone = true where space_id = :'space';
update public.profiles set time_zone = 'America/New_York' where id::text like '5f100000-%' and right(id::text, 2)::int % 9 = 1;
update public.profiles set time_zone = 'Asia/Tokyo' where id::text like '5f100000-%' and right(id::text, 2)::int % 9 = 2;
update public.profiles set time_zone_next = 'Europe/London', time_zone_from = '2027-01-10' where id = '5f100000-0000-4000-8000-000000000003';
update public.profiles set time_zone_next = 'America/New_York', time_zone_from = '2027-01-21' where id = '5f100000-0000-4000-8000-000000000004';
-- One inactive, one who left their family on the 15th, one who joins a family tomorrow, two solo.
update public.memberships set status = 'left' where user_id = '5f100000-0000-4000-8000-000000000006';
update public.buddy_family_members set left_on = '2027-01-15' where user_id = '5f100000-0000-4000-8000-000000000007';
update public.buddy_family_members set joined_on = '2027-01-21' where user_id = '5f100000-0000-4000-8000-000000000008';
update public.memberships set solo_since = '2027-01-02' where user_id in ('5f100000-0000-4000-8000-000000000009', '5f100000-0000-4000-8000-000000000007');
-- A buddy pair that ended, and one that starts tomorrow.
update public.buddy_pairs set ended_on = '2027-01-12' where member_a = '5f100000-0000-4000-8000-000000000010' or member_b = '5f100000-0000-4000-8000-000000000010';
update public.buddy_pairs set started_on = '2027-01-21' where member_a = '5f100000-0000-4000-8000-000000000011' or member_b = '5f100000-0000-4000-8000-000000000011';
set session_replication_role = origin;
analyze;
select set_config('request.jwt.claims', json_build_object('sub', '5f000000-0000-4000-8000-0000000000a1', 'role', 'authenticated')::text, false) \g /dev/null

-- The one-member answers, for everyone, to compare the helpers with.
create temp table one as
select m.user_id, private.member_date(:'space', m.user_id) as today, private.member_today(m.user_id) as own_today,
       private.current_family(m.user_id, :'space') as family_id, private.current_buddy(:'space', m.user_id) as buddy_id
from public.memberships m where m.space_id = :'space';
\timing on
create temp table before_members as select public.admin_members(:'space', false) as a;
select public.admin_members(:'space', false) is not null \g /dev/null
select public.admin_members(:'space', false) is not null \g /dev/null
create temp table before_waiting as select public.admin_waiting(:'space') as a;
select public.admin_waiting(:'space') is not null \g /dev/null
select public.admin_waiting(:'space') is not null \g /dev/null
\timing off
create temp table before_nobuddy as select * from private.no_buddy(:'space');
\i :update
\timing on
create temp table after_members as select public.admin_members(:'space', false) as a;
select public.admin_members(:'space', false) is not null \g /dev/null
select public.admin_members(:'space', false) is not null \g /dev/null
create temp table after_waiting as select public.admin_waiting(:'space') as a;
select public.admin_waiting(:'space') is not null \g /dev/null
select public.admin_waiting(:'space') is not null \g /dev/null
\timing off
create temp table after_nobuddy as select * from private.no_buddy(:'space');
select (select count(*) from one) as members,
       (select count(*) from one o join private.member_days(:'space') d using (user_id)
         where o.today is not distinct from d.today and o.own_today is not distinct from d.own_today) as same_days,
       (select count(*) from one o join private.current_families(:'space') f using (user_id) where o.family_id is not distinct from f.family_id) as same_family,
       (select count(*) from one o join private.current_buddies(:'space') b using (user_id) where o.buddy_id is not distinct from b.buddy_id) as same_buddy,
       (select count(distinct today) from one) as distinct_dates,
       (select count(*) from one where family_id is null) as no_family,
       (select count(*) from one where buddy_id is null) as no_buddy;
select (select a from before_members) = (select a from after_members) as members_list_same,
       jsonb_array_length((select a from after_members)) as rows,
       (select a from before_waiting) = (select a from after_waiting) as waiting_same,
       (select a from after_waiting) ->> 'no_family' as no_family, (select a from after_waiting) ->> 'no_buddy' as no_buddy_pair,
       (select count(*) from (select * from before_nobuddy except select * from after_nobuddy) x)
     + (select count(*) from (select * from after_nobuddy except select * from before_nobuddy) x) as no_buddy_rows_differing;
