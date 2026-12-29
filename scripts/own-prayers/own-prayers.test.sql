-- OWN-PRAYERS' own test (Reviewer, #830 28 Dec 15:57). Rolls back. Prints TAP.
-- psql -X -v ON_ERROR_STOP=1 -f scripts/own-prayers/own-prayers.test.sql (a throwaway local database with every migration).
-- 1. The rule, both ways, on the coach test's own names (workers/coach/src/check.test.ts on #1014, d39c57f7): every name the
--    coach leaves out is only a prayer here, and every name it keeps is not. Copied as they are, curly quotes included.
-- 2. Which actions are found in January: only one of their own, in a month from January, running on a day from the 1st, for an active
--    member of an active Space, one row per action however often it was edited.
-- 3. The second part (Reviewer, 16:12): December's actions that may yet be carried over. One already carried over is in
--    January only, never in both. One that ended, or whose goal was dropped, is in neither.
-- 4. Nothing it returns changes when the member is on excused days.
\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\pset format unaligned
\ir checks.sql
begin;
create function pg_temp.ok(p_n int, p_ok boolean, p_what text) returns text language sql as $$
  select case when coalesce(p_ok, false) then 'ok ' else 'not ok ' end || p_n || ' - ' || p_what $$;
select '1..15';

-- 1. The names ----------------------------------------------------------------------------------------------------------
create temp table coach_out (name text);   -- 'left out, and the rest of the plan stands' and 'the names people here use'
insert into coach_out values ('Pray Fajr'), ('pray fajr.'), ('Fajr'), ('Fajr prayer'), ('Pray Isha every day'), ('Pray Zuhr on your break'),
  ('Pray Zuhr at break'), ('Pray Dhuhr at work'), ('Pray Fajr as soon as you wake'), ('Pray Isha before bed'), ('Pray Asr and Maghrib'),
  ('Pray Fajr, Zuhr and Asr daily'), ('Pray all five prayers'), ('Pray my five daily prayers'), ('Pray five times a day'), ('Pray 5 times daily'),
  ('Say my prayers'), ('Keep up your salah'), ('Don’t miss Fajr'), ('Never miss a prayer today'), ('Pray Jumu’ah'), ('Observe the daily salat'),
  ('Kirun Subhi'), ('Kírun Súbhi'), ('Ki irun Zuhr'), ('Kirun Asri lojoojumo'), ('Kirun Ishai'), ('Yi sallar Asuba'), ('Sallar Asuba'),
  ('Yi sallar La’asar kullum'), ('Yi sallar Magariba'), ('Yi sallar Isha’i'), ('Subhi'), ('Pray Subhi'), ('Pray Zuhri at work'), ('Pray Asri'),
  ('Pray Magrib'), ('Pray Ishai every day');
create temp table coach_keeps (name text);   -- 'their own habit, and it stays', 'more than the prayer', and the rest of those plans
insert into coach_keeps values ('Pray Maghrib in the masjid'), ('Go to the masjid for Fajr'), ('Walk to the mosque for Jumu’ah'), ('Pray Isha in jama’ah'),
  ('Pray Maghrib with my children'), ('Pray Fajr early'), ('Pray Asr as soon as it starts'), ('Pray Asr at first chance'), ('Pray Fajr on time'),
  ('Pray all five on time'), ('Pray witr'), ('Pray witr after Isha'), ('Pray Isha and witr'), ('Pray tahajjud'), ('Pray Duha'),
  ('Pray extra prayers after Maghrib'), ('Wake up for Fajr'), ('Make wudu before Asr'), ('Read after Fajr'), ('Pray Fajr, then read a page'),
  ('Fajr adhkar'), ('Dhikr after each prayer'), ('Pray for my parents'), ('Put my prayer mat out before bed'),
  ('Kirun Subhi ni mosalasi'), ('Yi sallar Asuba a masallaci'), ('Yi salla akan lokaci'), ('Yi wutiri'), ('Kirun oru'), ('Ka Qur’an lojoojumo'),
  ('Yi karatu kullum'), ('Yi azumi'), ('Tashi da asuba'), ('Ji ni kutukutu'), ('Read da asuba'), ('Kirun'),
  ('Set an alarm for Fajr'), ('Set an alarm for Subhi'), ('Pray the sunnah before Fajr');
select pg_temp.ok(1, (select count(*) = 38 and bool_and(pg_temp.only_a_prayer(name)) from coach_out),
  'all 38 names the coach leaves out are only a prayer' || coalesce(': not ' || (select string_agg(name, ', ') from coach_out where not pg_temp.only_a_prayer(name)), ''));
select pg_temp.ok(2, (select count(*) = 39 and not bool_or(pg_temp.only_a_prayer(name)) from coach_keeps),
  'none of the 39 names the coach keeps is' || coalesce(': yet ' || (select string_agg(name, ', ') from coach_keeps where pg_temp.only_a_prayer(name)), ''));
select pg_temp.ok(3, pg_temp.only_a_prayer(E'  PRAY\u00a0 FAJR.  ') and pg_temp.only_a_prayer('pray fajr .') and not pg_temp.only_a_prayer('Pray Fajr..')
                     and not pg_temp.only_a_prayer(null) and not pg_temp.only_a_prayer(''),
  'spacing, capitals and one full stop as the coach reads them; two full stops, nothing or null are not');

-- 2. Which actions ------------------------------------------------------------------------------------------------------
create function pg_temp.u(p text) returns uuid language sql immutable as $$ select ('0e7a0000-0000-4000-8000-0000000000' || p)::uuid $$;
insert into auth.users (id, email) select pg_temp.u(x), 'op-test-' || x || '@example.test' from unnest(array['01','02','03','04','05','06','07','08','09','10']) x;
update public.profiles set first_name = 'Made-up', time_zone = 'Africa/Lagos' where id::text like '0e7a0000-%';
update public.profiles set gender = 'sister' where id = pg_temp.u('02');
insert into public.spaces (id, slug, name) values (pg_temp.u('a1'), 'own-prayers-test', 'Own prayers test'), (pg_temp.u('a2'), 'own-prayers-closed', 'Closed');
update public.spaces set status = 'archived' where id = pg_temp.u('a2');
insert into public.memberships (space_id, user_id, role, status)
select pg_temp.u('a1'), pg_temp.u(x), (case x when '01' then 'owner' else 'member' end)::public.space_role, case x when '08' then 'left' else 'active' end
  from unnest(array['01','02','03','04','05','06','07','08']) x
union all select pg_temp.u('a2'), pg_temp.u('09'), 'member', 'active';
-- Goals: g1 January for 01..09; gd December for 03 (carried-on December actions keep effective_to empty); gx January for 05, dropped from the 1st.
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select pg_temp.u('b' || right(x, 1)), case x when '09' then pg_temp.u('a2') else pg_temp.u('a1') end, pg_temp.u(x), '2027-01-01', 'faith', 'Pray better', 1, 'month'
  from unnest(array['01','02','03','04','06','07','08','09']) x;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit, dropped_from) values
  (pg_temp.u('c3'), pg_temp.u('a1'), pg_temp.u('03'), '2026-12-01', 'faith', 'Pray better', 1, 'month', null),
  (pg_temp.u('c5'), pg_temp.u('a1'), pg_temp.u('05'), '2027-01-01', 'faith', 'Pray better', 1, 'month', '2027-01-01');
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, must, effective_from, effective_to, schedule, days, amount, excused)
values
  -- 01 (the owner ticks too): found, a MUST. And a habit of their own that isn't only a prayer: not found.
  (pg_temp.u('d1'), pg_temp.u('a1'), pg_temp.u('01'), pg_temp.u('b1'), pg_temp.u('e1'), 'Pray Fajr', true, '2027-01-01', null, 'daily', null, 1, false),
  (pg_temp.u('d2'), pg_temp.u('a1'), pg_temp.u('01'), pg_temp.u('b1'), pg_temp.u('e2'), 'Pray Fajr on time', true, '2027-01-01', null, 'daily', null, 1, false),
  -- 02, a sister who marks it for excused days: found, once (two versions: renamed on the 5th to more than the prayer).
  (pg_temp.u('d3'), pg_temp.u('a1'), pg_temp.u('02'), pg_temp.u('b2'), pg_temp.u('e3'), 'Kirun Subhi', false, '2027-01-01', '2027-01-04', 'daily', null, 1, true),
  (pg_temp.u('d4'), pg_temp.u('a1'), pg_temp.u('02'), pg_temp.u('b2'), pg_temp.u('e3'), 'Kirun Subhi ni mosalasi', false, '2027-01-05', null, 'daily', null, 1, true),
  (pg_temp.u('d5'), pg_temp.u('a1'), pg_temp.u('02'), pg_temp.u('b2'), pg_temp.u('e4'), 'Yi sallar Isha’i', true, '2027-01-01', null, 'weekdays', null, 1, true),
  -- 03: December's "Pray Isha" with effective_to empty ends with December: not found. January's is.
  (pg_temp.u('d6'), pg_temp.u('a1'), pg_temp.u('03'), pg_temp.u('c3'), pg_temp.u('e5'), 'Pray Isha', true, '2026-12-01', null, 'daily', null, 1, false),
  (pg_temp.u('d7'), pg_temp.u('a1'), pg_temp.u('03'), pg_temp.u('b3'), pg_temp.u('e6'), 'Pray Asr and Maghrib', false, '2027-01-01', null, 'daily', null, 1, false),
  -- 04: Friday only, the 1st: found. Saturday only, ended on the 1st: never runs: not found.
  (pg_temp.u('d8'), pg_temp.u('a1'), pg_temp.u('04'), pg_temp.u('b4'), pg_temp.u('e7'), 'Pray Jumu’ah', false, '2027-01-01', '2027-01-01', 'days', '{5}', 1, false),
  (pg_temp.u('d9'), pg_temp.u('a1'), pg_temp.u('04'), pg_temp.u('b4'), pg_temp.u('e8'), 'Pray Zuhr', false, '2027-01-01', '2027-01-01', 'days', '{6}', 1, false),
  -- 05: the goal dropped from the 1st: not found.
  (pg_temp.u('da'), pg_temp.u('a1'), pg_temp.u('05'), pg_temp.u('c5'), pg_temp.u('e9'), 'Pray Fajr', false, '2027-01-01', null, 'daily', null, 1, false),
  -- 08 left the Space, 09 is in a closed Space: not found.
  (pg_temp.u('db'), pg_temp.u('a1'), pg_temp.u('08'), pg_temp.u('b8'), pg_temp.u('ea'), 'Pray Fajr', false, '2027-01-01', null, 'daily', null, 1, false),
  (pg_temp.u('dc'), pg_temp.u('a2'), pg_temp.u('09'), pg_temp.u('b9'), pg_temp.u('eb'), 'Pray Fajr', false, '2027-01-01', null, 'daily', null, 1, false),
  -- 06: starts later in January: found.
  (pg_temp.u('dd'), pg_temp.u('a1'), pg_temp.u('06'), pg_temp.u('b6'), pg_temp.u('ec'), 'Say my prayers', false, '2027-01-20', null, 'daily', null, 1, false);
-- December, on 29 December. 01's "Pray Fajr" is already carried into January (same series): January only. 03's "Pray Isha"
-- (above) isn't in January yet: December. 04's "Pray Maghrib" was carried and renamed to more than the prayer: neither.
-- 05's December goal was dropped from the 20th, 06's December action ended on the 27th: neither.
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit, dropped_from)
select pg_temp.u('9' || right(x, 1)), pg_temp.u('a1'), pg_temp.u(x), '2026-12-01', 'faith', 'Pray better', 1, 'month', case x when '05' then '2026-12-20'::date end
  from unnest(array['01','04','05','06']) x;
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, must, effective_from, effective_to, schedule, days, amount)
values
  (pg_temp.u('f1'), pg_temp.u('a1'), pg_temp.u('01'), pg_temp.u('91'), pg_temp.u('e1'), 'Pray Fajr', true, '2026-12-01', null, 'daily', null, 1),
  (pg_temp.u('f2'), pg_temp.u('a1'), pg_temp.u('04'), pg_temp.u('94'), pg_temp.u('ef'), 'Pray Maghrib', false, '2026-12-01', null, 'daily', null, 1),
  (pg_temp.u('f3'), pg_temp.u('a1'), pg_temp.u('04'), pg_temp.u('b4'), pg_temp.u('ef'), 'Pray Maghrib in the masjid', false, '2027-01-01', null, 'daily', null, 1),
  (pg_temp.u('f4'), pg_temp.u('a1'), pg_temp.u('05'), pg_temp.u('95'), pg_temp.u('ed'), 'Pray Fajr', false, '2026-12-01', null, 'daily', null, 1),
  (pg_temp.u('f5'), pg_temp.u('a1'), pg_temp.u('06'), pg_temp.u('96'), pg_temp.u('ee'), 'Pray Isha', false, '2026-12-01', '2026-12-27', 'daily', null, 1);
-- 07: WMT's own prayers (builtin), not theirs: not found.
insert into public.tasks (space_id, owner_id, title, builtin, effective_from, amount)
values (pg_temp.u('a1'), pg_temp.u('07'), 'Fajr', 'fajr', '2027-01-01', 1);

create temp table found as select * from pg_temp.own_prayers('2027-01-01');
select pg_temp.ok(4, (select array_agg(title || case when must then ' (MUST)' else '' end order by title) from found)
                     = array['Kirun Subhi', 'Pray Asr and Maghrib', 'Pray Fajr (MUST)', 'Pray Jumu’ah', 'Say my prayers', 'Yi sallar Isha’i (MUST)'],
  'found: exactly the six actions of their own that only repeat a prayer and run from 1 January'
  || ' (got: ' || coalesce((select string_agg(title, ', ' order by title) from found), 'none') || ')');
select pg_temp.ok(5, (select count(*) from found where user_id = pg_temp.u('02')) = 2 and not exists (select 1 from found where title like '%mosalasi'),
  'an action renamed on the 5th counts once, by the name that ran from the 1st');
select pg_temp.ok(6, not exists (select 1 from found where user_id = pg_temp.u('03') and title = 'Pray Isha'),
  'a December action with its end left empty ends with December');
select pg_temp.ok(7, not exists (select 1 from found where user_id in (pg_temp.u('05'), pg_temp.u('07'), pg_temp.u('08'), pg_temp.u('09'))),
  'not found: a dropped goal, WMT''s own prayers, a member who left, a closed Space');
select pg_temp.ok(8, not exists (select 1 from found where title = 'Pray Zuhr'), 'not found: an action whose only days never come');
select pg_temp.ok(9, (select array_agg(c) from pg_temp.own_prayers_counts('2027-01-01', '2026-12-29') c)
                     = array['January, already set', '  members: 5', '  actions: 6', '  of them a MUST: 2',
                             'December, may be carried over', '  members: 1', '  actions: 1', '  of them a MUST: 1'],
  'the public counts: members, actions, MUSTs for each part, and nothing else');
select pg_temp.ok(10, not exists (select 1 from pg_temp.own_prayers('2027-02-01')), 'nothing from February: no February goals yet');

-- 3. December, may be carried over ---------------------------------------------------------------------------------------
create temp table carry as select * from pg_temp.own_prayers_carry('2027-01-01', '2026-12-29');
select pg_temp.ok(11, (select array_agg(title || case when must then ' (MUST)' else '' end) from carry) = array['Pray Isha (MUST)']
                      and (select user_id from carry) = pg_temp.u('03'),
  'December: only the action that is only a prayer, in force today, and not in January yet'
  || ' (got: ' || coalesce((select string_agg(title, ', ' order by title) from carry), 'none') || ')');
select pg_temp.ok(12, exists (select 1 from found where series_id = pg_temp.u('e1'))
                      and not exists (select 1 from found f join carry c using (space_id, user_id, series_id)),
  'already carried over: in January only, never in both');
select pg_temp.ok(13, not exists (select 1 from carry where user_id in (pg_temp.u('04'), pg_temp.u('05'), pg_temp.u('06')))
                      and not exists (select 1 from found where series_id in (pg_temp.u('ef'), pg_temp.u('ed'), pg_temp.u('ee'))),
  'in neither: carried over and renamed to more than the prayer, a dropped December goal, an action that ended');

-- 4. Excused days change nothing it returns -----------------------------------------------------------------------------
create temp table before as select 1 as part, * from pg_temp.own_prayers('2027-01-01') union all select 2, * from pg_temp.own_prayers_carry('2027-01-01', '2026-12-29');
create temp table before_counts as select * from pg_temp.own_prayers_counts('2027-01-01', '2026-12-29') c;
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.u('02'), '2026-12-27', '2027-01-06'), (pg_temp.u('03'), '2026-12-27', '2027-01-06');
update public.profiles set gender = 'sister' where id = pg_temp.u('03');
update public.tasks set excused = true where owner_id = pg_temp.u('03');
create temp table after as select 1 as part, * from pg_temp.own_prayers('2027-01-01') union all select 2, * from pg_temp.own_prayers_carry('2027-01-01', '2026-12-29');
select pg_temp.ok(14, (select count(*) from (select * from before except select * from after union all select * from after except select * from before) d) = 0
                      and (select array_agg(c) from pg_temp.own_prayers_counts('2027-01-01', '2026-12-29') c) = (select array_agg(c) from before_counts),
  'members on excused days, in both parts: the same rows and counts, word for word');
select pg_temp.ok(15, (select array_agg(attname::text order by attnum) from pg_attribute
                        where attrelid = 'pg_temp.found'::regclass and attnum > 0 and not attisdropped)
                      = array['space_id', 'user_id', 'series_id', 'title', 'must']
                      and (select array_agg(attname::text order by attnum) from pg_attribute
                            where attrelid = 'pg_temp.carry'::regclass and attnum > 0 and not attisdropped)
                      = array['space_id', 'user_id', 'series_id', 'title', 'must'],
  'both parts return the member, the action and MUST: no dates, no status, no ticks');
rollback;
