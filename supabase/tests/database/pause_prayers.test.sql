-- PAUSE-PRAYERS (Reviewer, #830 27 Dec 05:46): when an approved pause of some actions covers every action of the member's
-- own that would count that day, the five prayers are paused that day too. Made-up members in a Space with built-in salah;
-- March 2027 starts on a Monday.
--   u1: three actions (two daily, one on Mondays), all paused 10 to 16 March.
--   u2: two daily actions, one paused 10 to 16 March and again 20 to 22 March.
--   u3: one daily action paused 10 to 16 March; another ends on 11 March, a third starts on 14 March.
--   u4: one Monday action, paused 8 to 14 March.        u5: a Monday action paused, a Wednesday one not.
--   u6: a sister whose only March action is skipped on excused days; a February action is "paused" 1 to 5 March.
--   u7: a sister: one action skipped on excused days, one paused 10 to 16 March; excused 11 to 13 March.
--   u9: no March actions at all; a February action is "paused" 1 to 5 March.    u0: an admin.
--   m1 to m5: one daily action each, paused 25 to 31 March (m5 also on 22 March), for the admin's full pauses.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(41);

select set_config('wmt.test_now', '2027-02-01 08:00+00', true);
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('f8970000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.s() returns uuid language sql immutable as $$ select 'f8970000-0000-4000-8000-0000000000a1'::uuid $$;
create function pg_temp.t(k int) returns uuid language sql immutable as $$ select ('f8970000-0000-4000-8000-0000000c' || lpad(k::text, 4, '0'))::uuid $$;
create function pg_temp.series(variadic k int[]) returns uuid[] language sql as $$
  select array_agg(series_id) from public.tasks where id in (select pg_temp.t(x) from unnest(k) x)
$$;

insert into auth.users (id, email) select pg_temp.u(n), 'pp-' || n || '@example.test' from unnest(array[0, 1, 2, 3, 4, 5, 6, 7, 9]) n;
update public.profiles set gender = case when id in (pg_temp.u(6), pg_temp.u(7)) then 'sister' else 'brother' end,
       first_name = 'Member' where id in (select pg_temp.u(n) from unnest(array[0, 1, 2, 3, 4, 5, 6, 7, 9]) n);
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'pause-prayers', 'Pause prayers');
insert into public.space_settings (space_id, salah_built_in, blocked_day_is_missed, miss_reflection_note, miss_buddy_note)
values (pg_temp.s(), true, false, false, false);
insert into public.memberships (space_id, user_id, role)
select pg_temp.s(), pg_temp.u(n), (case when n = 0 then 'admin' else 'member' end)::public.space_role
  from unnest(array[0, 1, 2, 3, 4, 5, 6, 7, 9]) n;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select ('f8970000-0000-4000-8000-0000000000b' || n)::uuid, pg_temp.s(), pg_temp.u(n), date '2027-03-01', 'faith'::public.pillar, 'March goal', 30, 'days'
  from unnest(array[1, 2, 3, 4, 5, 6, 7]) n
union all
select ('f8970000-0000-4000-8000-000000000fb' || n)::uuid, pg_temp.s(), pg_temp.u(n), date '2027-02-01', 'faith'::public.pillar, 'February goal', 28, 'days'
  from unnest(array[6, 9]) n;
insert into public.tasks (id, space_id, owner_id, goal_id, title, schedule, days, excused, effective_from, effective_to)
select pg_temp.t(k), pg_temp.s(), pg_temp.u(n),
       (case when feb then 'f8970000-0000-4000-8000-000000000fb' else 'f8970000-0000-4000-8000-0000000000b' end || n)::uuid,
       title, (case when days is null then 'daily' else 'days' end)::public.task_schedule, days, excused,
       case when feb then date '2027-02-01' else coalesce(starts, date '2027-03-01') end,
       case when feb then date '2027-02-28' else ends end
  from (values
    (11, 1, 'A1', null::smallint[], false, false, null::date, null::date),
    (12, 1, 'A2', null, false, false, null, null),
    (13, 1, 'A3 Mondays', '{1}', false, false, null, null),
    (21, 2, 'B1', null, false, false, null, null),
    (22, 2, 'B2', null, false, false, null, null),
    (31, 3, 'C1', null, false, false, null, null),
    (32, 3, 'C2 from the 14th', null, false, false, '2027-03-14', null),
    (33, 3, 'C3 to the 11th', null, false, false, null, '2027-03-11'),
    (41, 4, 'D1 Mondays', '{1}', false, false, null, null),
    (51, 5, 'D2 Mondays', '{1}', false, false, null, null),
    (52, 5, 'D3 Wednesdays', '{3}', false, false, null, null),
    (61, 6, 'F0 February', null, false, true, null, null),
    (62, 6, 'F1', null, true, false, null, null),
    (71, 7, 'E1', null, true, false, null, null),
    (72, 7, 'E2', null, false, false, null, null),
    (91, 9, 'G0 February', null, false, true, null, null)
  ) v (k, n, title, days, excused, feb, starts, ends);
insert into public.excused_periods (user_id, starts_on, ends_on) values
  (pg_temp.u(6), '2027-03-02', '2027-03-06'),
  (pg_temp.u(7), '2027-03-11', '2027-03-14');

create function pg_temp.m(n int) returns uuid language sql immutable as $$ select ('f9150000-0000-4000-8000-0000000001e' || n)::uuid $$;
insert into auth.users (id, email) select pg_temp.m(n), 'pp-m' || n || '@example.test' from generate_series(1, 5) n;
update public.profiles set gender = 'brother', first_name = 'Member' where id in (select pg_temp.m(n) from generate_series(1, 5) n);
insert into public.memberships (space_id, user_id) select pg_temp.s(), pg_temp.m(n) from generate_series(1, 5) n;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select ('f9150000-0000-4000-8000-0000000001b' || n)::uuid, pg_temp.s(), pg_temp.m(n), date '2027-03-01', 'faith'::public.pillar, 'March goal', 30, 'days'
  from generate_series(1, 5) n;
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from)
select pg_temp.t(100 + n), pg_temp.s(), pg_temp.m(n), ('f9150000-0000-4000-8000-0000000001b' || n)::uuid, 'M action', date '2027-03-01'
  from generate_series(1, 5) n;

-- An approved pause of some actions, as an admin's approval leaves it.
create function pg_temp.pause(n int, p_start date, p_end date, p_series uuid[]) returns uuid language sql as $$
  insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, series_ids, reason, status, effective_from)
  values (pg_temp.s(), pg_temp.u(n), p_start, p_end, false, p_series, 'A made-up reason for these test days.', 'approved', p_start)
  returning id
$$;
select pg_temp.pause(1, '2027-03-10', '2027-03-16', pg_temp.series(11, 12, 13));
select pg_temp.pause(2, '2027-03-10', '2027-03-16', pg_temp.series(21));
select pg_temp.pause(2, '2027-03-20', '2027-03-22', pg_temp.series(21));
select pg_temp.pause(3, '2027-03-10', '2027-03-16', pg_temp.series(31));
select pg_temp.pause(4, '2027-03-08', '2027-03-14', pg_temp.series(41));
select pg_temp.pause(5, '2027-03-08', '2027-03-14', pg_temp.series(51));
select pg_temp.pause(6, '2027-03-01', '2027-03-05', pg_temp.series(61));
select pg_temp.pause(7, '2027-03-10', '2027-03-16', pg_temp.series(72));
select pg_temp.pause(9, '2027-03-01', '2027-03-05', pg_temp.series(91));
insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, series_ids, reason, status, effective_from)
select pg_temp.s(), pg_temp.m(n), d.s, d.e, false, pg_temp.series(100 + n), 'A made-up reason for these test days.', 'approved', d.s
  from generate_series(1, 5) n
 cross join lateral (values (date '2027-03-25', date '2027-03-31'), (date '2027-03-22', date '2027-03-22')) d (s, e)
 where d.s = date '2027-03-25' or n = 5;

-- How many prayers count that day, and what Today lists as set aside.
create function pg_temp.prayers(n int, p_day date) returns int language sql as $$
  select count(*)::int from private.tasks_on(pg_temp.s(), pg_temp.u(n), p_day) where builtin is not null
$$;
create function pg_temp.counted(n int, p_day date) returns int language sql as $$
  select count(*)::int from private.tasks_on(pg_temp.s(), pg_temp.u(n), p_day)
$$;
create function pg_temp.counted_m(n int, p_day date) returns int language sql as $$
  select count(*)::int from private.tasks_on(pg_temp.s(), pg_temp.m(n), p_day)
$$;
create function pg_temp.aside(n int, p_day date) returns text language sql as $$
  select string_agg((e ->> 'title') || ':' || (e ->> 'why'), ', ' order by o)
    from jsonb_array_elements(private.set_aside_on(pg_temp.s(), pg_temp.u(n), p_day)) with ordinality x (e, o)
$$;
create function pg_temp.tick_all(n int, p_day date) returns void language sql as $$
  insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select pg_temp.s(), id, pg_temp.u(n), p_day, true, now(), gen_random_uuid() from private.tasks_on(pg_temp.s(), pg_temp.u(n), p_day)
$$;
create function pg_temp.streak(n int) returns int language sql as $$
  select streak from public.member_stats where space_id = pg_temp.s() and user_id = pg_temp.u(n)
$$;

-- Every action paused ------------------------------------------------------------------------------------------
select is(pg_temp.prayers(1, '2027-03-09'), 5, 'PP-1: the day before the pause, the five prayers count');
select is(pg_temp.counted(1, '2027-03-10'), 0, 'PP-2: the first day of a pause of every action: nothing counts, prayers included');
select is(pg_temp.aside(1, '2027-03-10'), 'Fajr:paused, Dhuhr:paused, Asr:paused, Maghrib:paused, Isha:paused, A1:paused, A2:paused',
  'PP-3: Today lists the prayers first under "Paused today" (the Monday action isn''t due on a Wednesday)');
select is(pg_temp.counted(1, '2027-03-15'), 0, 'PP-4: a Monday, with the Monday action due and paused too: nothing counts');
select is((select e ->> 'title' from jsonb_array_elements(private.set_aside_on(pg_temp.s(), pg_temp.u(1), '2027-03-12')) e where e ->> 'builtin' = 'dhuhr'),
  'Jumu''ah or Dhuhr', 'PP-5: a Friday inside the pause: Jumu''ah is paused too, by its Friday name');
select is(pg_temp.counted(1, '2027-03-16'), 0, 'PP-6: the last day of the pause is paused');
select is(pg_temp.prayers(1, '2027-03-17'), 5, 'PP-7: the day after it ends, the prayers count again');
select ok(not exists (select 1 from private.tasks_on(pg_temp.s(), pg_temp.u(1), '2027-03-11') where builtin is not null),
  'PP-8: a paused prayer can''t be ticked: ticking asks tasks_on');

-- All but one --------------------------------------------------------------------------------------------------
select is(pg_temp.prayers(2, '2027-03-11'), 5, 'PP-9: one action of their own still counts, so the five prayers count as before');
select is(pg_temp.aside(2, '2027-03-11'), 'B1:paused', 'PP-10: and only the paused action is set aside');

-- An action starting or ending inside the pause ------------------------------------------------------------------
select is(pg_temp.prayers(3, '2027-03-11'), 5, 'PP-11: an unpaused action still running (to the 11th): the prayers count');
select is(pg_temp.counted(3, '2027-03-12'), 0, 'PP-12: once it has ended, only paused actions are left: the prayers are paused');
select is(pg_temp.counted(3, '2027-03-13'), 0, 'PP-13: and the next day too');
select is(pg_temp.prayers(3, '2027-03-14'), 5, 'PP-14: an unpaused action starting inside the pause makes the prayers count from its first day');

-- Days with nothing due --------------------------------------------------------------------------------------------
select is(pg_temp.counted(4, '2027-03-08'), 0, 'PP-15: their only action is due and paused: nothing counts');
select is(pg_temp.counted(4, '2027-03-09'), 0,
  'PP-16: a day with nothing of theirs due: paused, because the pause covers every action they have (whatever its weekdays)');
select is(pg_temp.counted(5, '2027-03-08'), 0,
  'PP-17: the Monday: the paused action is due and the Wednesday one isn''t, so it isn''t "still counting": paused');
select is(pg_temp.prayers(5, '2027-03-09'), 5,
  'PP-18: a Tuesday, nothing due, and one action of theirs isn''t paused: the prayers count, as now');
select is(pg_temp.prayers(5, '2027-03-10'), 5, 'PP-19: the Wednesday, their unpaused action is due: the prayers count');

-- No actions of their own; excused days -----------------------------------------------------------------------------
select is(pg_temp.prayers(9, '2027-03-03'), 5, 'PP-20: no actions of their own this month: a pause doesn''t touch the prayers');
select is(pg_temp.prayers(6, '2027-03-03'), 5,
  'PP-21: excused days alone never pause the prayers: their only action is set aside for excused days, none by the pause');
select is(pg_temp.counted(7, '2027-03-10'), 6, 'PP-22: before her excused days, the action skipped on excused days counts, with the prayers');
select is(pg_temp.counted(7, '2027-03-11'), 0,
  'PP-23: on an excused day inside the pause, one action is excused and the other paused: the prayers are paused too');
select is(pg_temp.aside(7, '2027-03-11'), 'Fajr:paused, Dhuhr:paused, Asr:paused, Maghrib:paused, Isha:paused, E1:excused, E2:paused',
  'PP-24: and Today says which is which');
select is(pg_temp.counted(7, '2027-03-14'), 6, 'PP-25: when her excused days end, that action counts again, so the prayers do too');

-- The day close and the streak on both sides ----------------------------------------------------------------------
select set_config('wmt.test_now', '2027-03-09 12:00+00', true);
select pg_temp.tick_all(1, '2027-03-09');
select set_config('wmt.test_now', '2027-03-17 12:00+00', true);
select pg_temp.tick_all(1, '2027-03-17');
select set_config('wmt.test_now', '2027-03-18 12:00+00', true);
select is(private.close_member_day(pg_temp.s(), pg_temp.u(1), '2027-03-09')::text || ' ' || pg_temp.streak(1), 'perfect 1',
  'PP-26: the day before the pause, everything ticked: perfect, streak 1');
select is(private.close_member_day(pg_temp.s(), pg_temp.u(1), '2027-03-10')::text || ' ' || pg_temp.streak(1), 'no_tasks 1',
  'PP-27: a paused day at 0 of 5 prayers is no longer missed: it closes as nothing to count, and the streak holds');
select is(private.close_member_day(pg_temp.s(), pg_temp.u(1), '2027-03-16')::text || ' ' || pg_temp.streak(1), 'no_tasks 1',
  'PP-28: the last day of the pause too');
select is(private.close_member_day(pg_temp.s(), pg_temp.u(1), '2027-03-17')::text || ' ' || pg_temp.streak(1), 'perfect 2',
  'PP-29: the day after, everything ticked: the streak carries on from where it was');
select is(private.close_member_day(pg_temp.s(), pg_temp.u(2), '2027-03-11')::text, 'missed',
  'PP-30: with one action still counting, an unticked day is missed as before');

-- The words for the admin ------------------------------------------------------------------------------------------
select pg_temp.pause(1, '2027-03-25', '2027-03-26', pg_temp.series(11, 12));   -- leaves the Monday action out
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(0), 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select string_agg((x ->> 'prayers_too'), ' ' order by x ->> 'start_day')
             from jsonb_array_elements(public.pause_requests_for_admin(pg_temp.s())) x where (x -> 'member' ->> 'id')::uuid = pg_temp.u(1)),
  'true false', 'PP-31: the admin''s card says whether the prayers are paused too: every action chosen, or not');

-- Overlap: an admin's full pause replaces a pause of some actions from its first day on ---------------------------------
select set_config('wmt.test_now', '2027-03-12 09:00+00', true);
select lives_ok($$ select public.admin_create_pause(pg_temp.s(), pg_temp.u(2), '2027-03-12', '2027-03-25', true, '{}',
                    'A made-up emergency raised on WhatsApp today.') $$,
  'PP-32: an admin can give a full pause to someone who has a pause of some actions');
reset role;
select is((select string_agg(status || ' ' || end_day, ', ' order by start_day) from public.pause_requests
            where user_id = pg_temp.u(2) and not all_actions),
  'approved 2027-03-11, cancelled 2027-03-22',
  'PP-33: the running one ends the day before, and one that hadn''t started is cancelled');
select is((select start_day || ' ' || end_day from public.pauses where user_id = pg_temp.u(2) and cancelled_at is null),
  '2027-03-12 2027-03-25', 'PP-34: and the full pause is in place from that day');

-- The full pause shorter than the smaller one: the days after it stay paused (Reviewer, #830 06:25).
create function pg_temp.full(n int, p_start date, p_end date) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(0), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.admin_create_pause(pg_temp.s(), pg_temp.m(n), p_start, p_end, true, '{}', 'A made-up emergency raised on WhatsApp today.');
  execute 'reset role';
end $$;
create function pg_temp.some(n int) returns text language sql as $$
  select string_agg(status || ' ' || effective_from || ' ' || end_day, ', ' order by effective_from, created_at, status desc)
    from public.pause_requests where user_id = pg_temp.m(n) and not all_actions
$$;
select set_config('wmt.test_now', '2027-03-20 09:00+00', true);
select pg_temp.full(1, '2027-03-27', '2027-03-28');
select pg_temp.full(2, '2027-03-25', '2027-03-26');
select pg_temp.full(3, '2027-03-30', '2027-04-02');
select pg_temp.full(4, '2027-03-24', '2027-04-01');
select pg_temp.full(5, '2027-03-22', '2027-03-27');
select is(pg_temp.some(1), 'approved 2027-03-25 2027-03-26, approved 2027-03-29 2027-03-31',
  'PP-35: a full pause in the middle: the days before and after it stay paused');
select is(pg_temp.some(2), 'cancelled 2027-03-25 2027-03-31, approved 2027-03-27 2027-03-31',
  'PP-36: at the start: the smaller one is replaced, and the days after the full pause stay paused');
select is(pg_temp.some(3), 'approved 2027-03-25 2027-03-29', 'PP-37: at the end, running past it: the smaller one ends the day before');
select is(pg_temp.some(4), 'cancelled 2027-03-25 2027-03-31', 'PP-38: covering it all: the smaller one is cancelled');
select is(pg_temp.some(5), 'cancelled 2027-03-22 2027-03-22, cancelled 2027-03-25 2027-03-31, approved 2027-03-28 2027-03-31',
  'PP-39: two smaller ones under one full pause: both replaced, and the days after it stay paused');
select is((select count(*)::int from public.pause_requests a join public.pause_requests b on b.user_id = a.user_id
            where a.user_id = pg_temp.m(1) and a.effective_from = '2027-03-29' and b.effective_from = '2027-03-25'
              and a.series_ids = b.series_ids and a.reason = b.reason) || ' ' || pg_temp.counted_m(1, '2027-03-29'),
  '1 0', 'PP-40: the days after keep the same actions and reason, and the prayers stay paused with them');
select is((select string_agg(action, ', ' order by action) from public.audit_log
            where details ->> 'member' = pg_temp.m(1)::text and action like 'pause.%' and action <> 'pause.created_by_admin'),
  'pause.kept_after_full, pause.replaced_by_full', 'PP-41: each change has its own line in the log');

select * from finish();
rollback;
