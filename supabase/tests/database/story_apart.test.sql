-- 20270222997560 STORY-APART (Reviewer, #830 28 Dec 03:28): from the prayers' start date the weekly story tells closed days
-- only, with no day lost or told twice, and a day missed for a compulsory item gives no % to a family average and is never her
-- best day; her own average keeps it (Reviewer, c717). Made-up people in Lagos. The start date is Friday 1 January 2027; the group's standard is 75.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(29);

create function pg_temp.u(n bigint) returns uuid language sql immutable as $$ select ('73000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.d(t text) returns date language sql immutable as $$ select t::date $$;
set local session_replication_role = replica;   -- the rows as they'd stand; their own rules are tested elsewhere
insert into auth.users (id, email) select pg_temp.u(n), 'story-apart-' || n || '@example.test' from generate_series(1, 6) n;
insert into public.spaces (id, slug, name) values (pg_temp.u(101), 'story-apart', 'STORY APART, disposable');
insert into public.space_settings (space_id, default_time_zone, salah_built_in, daily_standard_pct, prayers_apart_from)
  values (pg_temp.u(101), 'Africa/Lagos', true, 75, '2027-01-01');
-- 1 Ade (the reader), 2 Bola, 3 Chidi (leave on 30 Dec), 4 Dayo (paused from 31 Dec): one family. 5 Efe, new on 1 January.
-- 6 Folake, excused from 27 December to 4 January.
insert into public.profiles (id, first_name, gender, time_zone)
  select pg_temp.u(n), name, 'brother', 'Africa/Lagos' from (values (1, 'Ade'), (2, 'Bola'), (3, 'Chidi'), (4, 'Dayo'), (5, 'Efe'), (6, 'Folake')) v(n, name)
  on conflict (id) do update set first_name = excluded.first_name, time_zone = excluded.time_zone;
insert into public.memberships (space_id, user_id, role, status, created_at, family_visibility_at)
  select pg_temp.u(101), pg_temp.u(n), 'member', 'active', case n when 5 then '2027-01-01 09:00+00' else '2026-11-01' end::timestamptz, '2026-11-01'
    from generate_series(1, 6) n on conflict do nothing;
insert into public.buddy_families (id, space_id, name) values (pg_temp.u(301), pg_temp.u(101), 'Story Family');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
  select pg_temp.u(101), pg_temp.u(301), pg_temp.u(n), '2026-12-01' from generate_series(1, 4) n;
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.u(6), '2026-12-27', '2027-01-05');
-- Ade's and Folake's five prayers.
insert into public.tasks (id, space_id, owner_id, series_id, title, schedule, anchor, builtin, amount, effective_from)
  select pg_temp.u(1000 + n * 10 + i), pg_temp.u(101), pg_temp.u(n), pg_temp.u(1000 + n * 10 + i), initcap(p), 'daily', 'any_time', p::text, 1, '2026-12-01'
    from (values (1), (6)) o(n), unnest(array['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']) with ordinality x(p, i);
-- Ade ticks all five every day from 28 December to Sunday 3 January, except Isha on 1 January.
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select pg_temp.u(101), pg_temp.u(1010 + i), pg_temp.u(1), day, true, day + time '12:00', gen_random_uuid()
    from generate_series('2026-12-28'::date, '2027-01-03', '1 day') day, generate_series(1, 5) i
   where not (day = '2027-01-01' and i = 5);
-- The closed days. Ade's 1 January and Bola's are missed for Isha at 100% of their own actions.
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed)
  select pg_temp.u(101), pg_temp.u(o), day::date, status::public.day_status, 7, 6, pct, mm from (values
    (1, '2026-12-28', 'met', 85, false), (1, '2026-12-29', 'perfect', 100, false), (1, '2026-12-30', 'met', 90, false),
    (1, '2026-12-31', 'missed', 50, false), (1, '2027-01-01', 'missed', 100, true), (1, '2027-01-02', 'perfect', 100, false),
    (2, '2026-12-28', 'met', 80, false), (2, '2026-12-29', 'met', 80, false), (2, '2026-12-30', 'met', 80, false),
    (2, '2026-12-31', 'met', 80, false), (2, '2027-01-01', 'missed', 100, true), (2, '2027-01-02', 'met', 80, false),
    (3, '2026-12-28', 'met', 90, false), (3, '2026-12-29', 'met', 90, false), (3, '2026-12-30', 'leave', 0, false),
    (3, '2026-12-31', 'met', 90, false), (3, '2027-01-01', 'met', 90, false), (3, '2027-01-02', 'met', 90, false),
    (4, '2026-12-28', 'met', 70, false), (4, '2026-12-29', 'met', 70, false), (4, '2026-12-30', 'met', 70, false),
    (4, '2026-12-31', 'paused', 0, false), (4, '2027-01-01', 'paused', 0, false), (4, '2027-01-02', 'paused', 0, false),
    (5, '2027-01-01', 'met', 80, false), (5, '2027-01-02', 'perfect', 100, false),
    (6, '2026-12-28', 'perfect', 100, false), (6, '2026-12-29', 'perfect', 100, false), (6, '2026-12-30', 'perfect', 100, false),
    (6, '2026-12-31', 'perfect', 100, false), (6, '2027-01-01', 'perfect', 100, false), (6, '2027-01-02', 'perfect', 100, false)) v(o, day, status, pct, mm);
update public.platform_flags set enabled = true where key = 'more_share_cards';
set local session_replication_role = origin;

create function pg_temp.story(p_user integer, p_now text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform set_config('wmt.test_now', p_now, true);
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p_user), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v := public.my_weekly_story(pg_temp.u(101));
  execute 'reset role';
  return v;
end $$;
create function pg_temp.cards(p_user integer, p_now text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform set_config('wmt.test_now', p_now, true);
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p_user), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v := public.my_share_cards(pg_temp.u(101));
  execute 'reset role';
  return v;
end $$;
create function pg_temp.family(p_user integer, p_now text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform set_config('wmt.test_now', p_now, true);
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p_user), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v := public.family_space(pg_temp.u(101));
  execute 'reset role';
  return v;
end $$;

-- Sunday 3 January, 6pm in Lagos: the first story from the start date.
create temp table s3 as select pg_temp.story(1, '2027-01-03 17:00+00') as v;
select is((select array[v ->> 'week_start', v ->> 'week_end'] from s3), array['2026-12-28', '2027-01-02'],
  'STORY-APART-1: 3 January tells Monday 28 December to Saturday 2 January');
select is((select (v ->> 'days_on_track')::int from s3), 4, 'STORY-APART-3: on track on four, though Sunday is fully ticked (it isn''t judged open)');
select is((select (v ->> 'average')::int from s3), 87, 'STORY-APART-4: her own average keeps every closed day, 1 January too, and not the open Sunday: 87, not 89');
select is((select v ->> 'best_day' from s3), '2026-12-29', 'STORY-APART-5: the best day isn''t the day missed for a prayer');
select is((select array[(v ->> 'prayers_done')::int, (v ->> 'prayers_total')::int] from s3), array[29, 30],
  'STORY-APART-6: the prayers line covers the same six days');
select is((select (v ->> 'prayers_apart')::boolean from s3), true, 'STORY-APART-7: and the story knows to say "prayers"');
select is((select (v ->> 'family_average')::int from s3), 82,
  'STORY-APART-8: the family average leaves out both days missed for Isha, and leave and pause as before: 82, not 84');
select is(pg_temp.story(1, '2027-01-03 16:59+00') ->> 'week_end', '2026-12-27', 'STORY-APART-9: before 6pm, last week''s story, as before');

-- Leave, a pause, someone new, excused days.
select is((select array[(v ->> 'days_on_track')::int, (v ->> 'average')::int] from (select pg_temp.story(3, '2027-01-03 17:00+00') v) x), array[5, 90],
  'STORY-APART-10: Chidi''s day of leave isn''t a tracked day');
select is((select array[(v ->> 'days_on_track')::int, (v ->> 'average')::int] from (select pg_temp.story(4, '2027-01-03 17:00+00') v) x), array[3, 70],
  'STORY-APART-11: Dayo''s paused days aren''t either');
select is((select array[v ->> 'week_start', v ->> 'days_on_track', v ->> 'average'] from (select pg_temp.story(5, '2027-01-03 17:00+00') v) x),
  array['2026-12-28', '2', '90'], 'STORY-APART-12: Efe, new on 1 January: her two days, in the same six');
select is((select array[(v ->> 'prayers_total')::int, (v ->> 'average')::int] from (select pg_temp.story(6, '2027-01-03 17:00+00') v) x), array[0, 100],
  'STORY-APART-13: Folake''s excused days say nothing about prayers');

-- Sunday 10 January: Sunday to Saturday, the 3rd told once.
set local session_replication_role = replica;
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed)
  select pg_temp.u(101), pg_temp.u(1), day, case when day = '2027-01-03' then 'perfect' else 'met' end::public.day_status, 5, 5,
         case when day = '2027-01-03' then 100 else 80 end, false
    from generate_series('2027-01-03'::date, '2027-01-09', '1 day') day;
set local session_replication_role = origin;
create temp table s10 as select pg_temp.story(1, '2027-01-10 17:00+00') as v;
select is((select array[v ->> 'week_start', v ->> 'week_end'] from s10), array['2027-01-03', '2027-01-09'],
  'STORY-APART-14: 10 January tells Sunday 3 to Saturday 9 January');
select is((select array[(v ->> 'days_on_track')::int, (v ->> 'average')::int] from s10), array[7, 82],
  'STORY-APART-15: seven closed days');
select ok((select (s3.v ->> 'week_end')::date < (s10.v ->> 'week_start')::date and (s10.v ->> 'week_start')::date = (s3.v ->> 'week_end')::date + 1 from s3, s10),
  'STORY-APART-16: no day lost between the two stories, none told twice');
select is((select v -> 'family_average' from s10), 'null'::jsonb, 'STORY-APART-17: one person''s results aren''t a family average');
select is(pg_temp.story(1, '2027-01-17 17:00+00') ->> 'week_start', '2027-01-10', 'STORY-APART-18: and on, Sunday to Saturday');

-- Tuesday 5 January: the family share card for 28 December to 3 January.
create temp table c5 as select pg_temp.cards(1, '2027-01-05 10:00+00') -> 'family' as v;
select is((select array[(v ->> 'pct')::int, (v ->> 'target')::int] from c5), array[83, 75],
  'STORY-APART-19: the family card leaves out the days missed for Isha (83, not 84), with the group''s own standard');
select is((select v ->> 'from' from c5), '2026-12-28', 'STORY-APART-20: its week is Monday to Sunday, as before');

-- Saturday 2 January: the family page's "this week". FAMILY-WEEK (20270222997620): from the start date only, so 1 January:
-- Ade's and Bola's days were missed for Isha (left out), Dayo was paused, so Chidi's 90 (it was 81 with 28 to 31 December).
select is((pg_temp.family(1, '2027-01-02 10:00+00') ->> 'week_pct')::int, 90,
  'STORY-APART-21: the family page''s week leaves out the days missed for Isha, and starts on 1 January: 90');

-- With no start date, everything is as before.
set local session_replication_role = replica;   -- past its date the guard keeps it; here, a group that never set one
update public.space_settings set prayers_apart_from = null where space_id = pg_temp.u(101);
set local session_replication_role = origin;
create temp table n3 as select pg_temp.story(1, '2027-01-03 17:00+00') as v;
select is((select array[v ->> 'week_start', v ->> 'week_end'] from n3), array['2026-12-28', '2027-01-03'], 'STORY-APART-22: no date: Monday to Sunday');
select is((select (v ->> 'average')::int from n3), 89, 'STORY-APART-23: no date: every day in the average, 1 January and the open Sunday (100) too: 89');
select is((select (v ->> 'days_on_track')::int from n3), 5, 'STORY-APART-24: no date: the open Sunday judged from its ticks, as before');
select is((select (v ->> 'prayers_apart')::boolean from n3), false, 'STORY-APART-25: no date: "prayer actions"');
select is((select v ->> 'best_day' from n3), '2026-12-29', 'STORY-APART-26: no date: the best day as before');
select is((select (v ->> 'family_average')::int from n3), 85, 'STORY-APART-27: no date: the family average as before');
select is((select array[(v ->> 'pct')::int, (v ->> 'target')::int] from (select pg_temp.cards(1, '2027-01-05 10:00+00') -> 'family' as v) x), array[85, 80],
  'STORY-APART-28: no date: the family card as before, its target 80');
select is((pg_temp.family(1, '2027-01-02 10:00+00') ->> 'week_pct')::int, 83, 'STORY-APART-29: no date: the family page as before');
select is((pg_temp.story(1, '2027-01-10 17:00+00') -> 'family_average'), '80'::jsonb, 'STORY-APART-30: no date: one person''s results (4 to 9 January, 80 each) average as before');

select * from finish();
rollback;
