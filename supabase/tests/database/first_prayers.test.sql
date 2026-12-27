-- FIRST-PRAYERS (Reviewer, #830 27 Dec 06:09, c582): on the first day the prayers count for a member, prayers they haven't
-- ticked can't make the day a missed one. Made-up members in Space S (built-in salah); March 2027 starts on a Monday.
-- Each member's prayers are added from Wed 10 March unless said otherwise.
--   u1: two actions of their own.          u2: five of their own.          u3: five, the first a MUST.
--   u4: four of their own.                 u5: five of their own, and Fajr marked MUST.
--   u6: no actions of their own.           u7: one action; a full pause 10 to 12 March.
--   u8: one action; prayers from Fri 12 March.
--   u9: one action in S (prayers from 1 March) and one in Space T (prayers from 10 March).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(22);

select set_config('wmt.test_now', '2027-02-01 08:00+00', true);
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('f8980000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.s() returns uuid language sql immutable as $$ select 'f8980000-0000-4000-8000-0000000000a1'::uuid $$;
create function pg_temp.s2() returns uuid language sql immutable as $$ select 'f8980000-0000-4000-8000-0000000000a2'::uuid $$;

insert into auth.users (id, email) select pg_temp.u(n), 'fp-' || n || '@example.test' from generate_series(1, 9) n;
update public.profiles set gender = 'brother', first_name = 'Member' where id in (select pg_temp.u(n) from generate_series(1, 9) n);
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'first-prayers', 'First prayers'), (pg_temp.s2(), 'first-prayers-t', 'Second space');
insert into public.space_settings (space_id, salah_built_in, blocked_day_is_missed, miss_reflection_note, miss_buddy_note)
select x, true, false, false, false from unnest(array[pg_temp.s(), pg_temp.s2()]) x;
insert into public.memberships (space_id, user_id) select pg_temp.s(), pg_temp.u(n) from generate_series(1, 9) n;
insert into public.memberships (space_id, user_id) values (pg_temp.s2(), pg_temp.u(9));

-- Their own actions, from 1 March.
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select ('f8980000-0000-4000-8000-0000000000b' || n)::uuid, pg_temp.s(), pg_temp.u(n), date '2027-03-01', 'faith'::public.pillar, 'Goal', 30, 'days'
  from unnest(array[1, 2, 3, 4, 5, 7, 8, 9]) n
union all
select 'f8980000-0000-4000-8000-0000000000c9'::uuid, pg_temp.s2(), pg_temp.u(9), date '2027-03-01', 'faith'::public.pillar, 'Goal', 30, 'days';
insert into public.tasks (space_id, owner_id, goal_id, title, must, effective_from)
select g.space_id, g.owner_id, g.id, 'Action ' || k, g.owner_id = pg_temp.u(3) and k = 1, date '2027-03-01'
  from public.goals g
  cross join lateral generate_series(1, case g.owner_id when pg_temp.u(1) then 2 when pg_temp.u(2) then 5 when pg_temp.u(3) then 5
                                                         when pg_temp.u(4) then 4 when pg_temp.u(5) then 5 else 1 end) k
 where g.owner_id in (select pg_temp.u(n) from generate_series(1, 9) n);

-- When each member's prayers were added.
update public.tasks set effective_from = case when owner_id = pg_temp.u(8) then date '2027-03-12'
                                              when owner_id = pg_temp.u(9) and space_id = pg_temp.s() then date '2027-03-01'
                                              else date '2027-03-10' end
 where builtin is not null and owner_id in (select pg_temp.u(n) from generate_series(1, 9) n);
update public.tasks set must = true where builtin = 'fajr' and owner_id = pg_temp.u(5);
insert into public.pauses (space_id, user_id, start_day, end_day) values (pg_temp.s(), pg_temp.u(7), '2027-03-10', '2027-03-12');

-- Tick n of their own actions and m prayers (in order), on that day, before it locks.
create function pg_temp.tick(n int, p_day date, p_own int, p_prayers int, p_space uuid default null) returns void language plpgsql as $$
begin
  perform set_config('wmt.test_now', (p_day + time '12:00')::text || '+00', true);
  insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select t.space_id, t.id, t.owner_id, p_day, true, now(), gen_random_uuid()
    from (select t.*, row_number() over (partition by t.builtin is null
                                         order by array_position(array['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'], t.builtin), t.title) as k
            from private.tasks_on(coalesce(p_space, pg_temp.s()), pg_temp.u(n), p_day) t) t
   where (t.builtin is null and t.k <= p_own) or (t.builtin is not null and t.k <= p_prayers);
end $$;
create function pg_temp.close(n int, p_day date, p_space uuid default null) returns text language plpgsql as $$
begin
  perform set_config('wmt.test_now', '2027-03-20 12:00+00', true);
  return private.close_member_day(coalesce(p_space, pg_temp.s()), pg_temp.u(n), p_day)::text;
end $$;
create function pg_temp.stored(n int, p_day date) returns text language sql as $$
  select status || ' ' || tasks_done || '/' || tasks_total || ' ' || pct || '%' from public.day_results
   where space_id = pg_temp.s() and user_id = pg_temp.u(n) and day = p_day
$$;

select pg_temp.tick(1, '2027-03-09', 2, 0);
select pg_temp.tick(1, '2027-03-10', 2, 0);
select pg_temp.tick(1, '2027-03-11', 2, 0);
select pg_temp.tick(2, '2027-03-10', 3, 0);
select pg_temp.tick(3, '2027-03-10', 5, 0);
update public.task_days set done = false where owner_id = pg_temp.u(3) and task_id in (select id from public.tasks where must and owner_id = pg_temp.u(3));
select pg_temp.tick(4, '2027-03-10', 3, 5);
select pg_temp.tick(5, '2027-03-10', 4, 0);
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select space_id, id, owner_id, '2027-03-10', true, now(), gen_random_uuid() from public.tasks
 where owner_id = pg_temp.u(5) and builtin in ('dhuhr', 'asr', 'maghrib', 'isha');
select pg_temp.tick(7, '2027-03-13', 1, 0);
select pg_temp.tick(8, '2027-03-12', 1, 0);
select pg_temp.tick(9, '2027-03-10', 1, 0);
select pg_temp.tick(9, '2027-03-10', 1, 0, pg_temp.s2());

-- Which day is the first ----------------------------------------------------------------------------------------------
select ok(private.is_first_prayer_day(pg_temp.s(), pg_temp.u(1), '2027-03-10') and not private.is_first_prayer_day(pg_temp.s(), pg_temp.u(1), '2027-03-11')
          and not private.is_first_prayer_day(pg_temp.s(), pg_temp.u(1), '2027-03-09'),
  'FP-1: the first day is the day the prayers were added, and only that day');
select ok(not private.is_first_prayer_day(pg_temp.s(), pg_temp.u(7), '2027-03-10') and private.is_first_prayer_day(pg_temp.s(), pg_temp.u(7), '2027-03-13'),
  'FP-2: added inside a pause, the first day is the first day after it');

-- How it's judged ----------------------------------------------------------------------------------------------------
select is(pg_temp.close(1, '2027-03-09'), 'perfect', 'FP-3: the day before, without prayers: as always');
select is(pg_temp.close(1, '2027-03-10') || ' / ' || pg_temp.stored(1, '2027-03-10'), 'perfect / perfect 2/2 100%',
  'FP-4: their own actions all done and no prayers: judged on their own actions, perfect');
select is(pg_temp.close(1, '2027-03-11'), 'missed', 'FP-5: the second day counts as always');
select is(pg_temp.close(1, '2027-03-10') || ' / ' || pg_temp.stored(1, '2027-03-10'), 'perfect / perfect 2/2 100%',
  'FP-6: the day closed again gives the same answer, the day after it notwithstanding');
select is(pg_temp.close(2, '2027-03-10') || ' / ' || pg_temp.stored(2, '2027-03-10'), 'missed / missed 3/10 30%',
  'FP-7: own actions under 80%: missed either way, and the usual numbers are kept for the missed-day page');
select is(pg_temp.close(3, '2027-03-10'), 'missed', 'FP-8: their own MUST missed: still missed');
select is(pg_temp.close(4, '2027-03-10') || ' / ' || pg_temp.stored(4, '2027-03-10'), 'met / met 8/9 88%',
  'FP-9: every prayer done and few of their own: the usual count is better, so it stands');
select is(pg_temp.close(5, '2027-03-10'), 'met', 'FP-10: an unticked prayer marked MUST doesn''t make that day missed');
select is(pg_temp.close(6, '2027-03-10') || ' / ' || pg_temp.stored(6, '2027-03-10'), 'no_tasks / no_tasks 0/0 0%',
  'FP-11: no actions of their own and no prayer ticked: nothing to do, not missed');
select is(pg_temp.close(6, '2027-03-11'), 'missed', 'FP-12: and the next day, as always');
select is(pg_temp.close(7, '2027-03-12') || ' ' || pg_temp.close(7, '2027-03-13'), 'paused perfect',
  'FP-13: a pause first, then the first day after it is judged by the rule');
select is((select title from private.tasks_on(pg_temp.s(), pg_temp.u(8), '2027-03-12') where builtin = 'dhuhr') || ' / ' || pg_temp.close(8, '2027-03-12'),
  'Jumu''ah or Dhuhr / perfect', 'FP-14: a Friday first day, with Jumu''ah, is judged the same way');
select is(pg_temp.close(9, '2027-03-10'), 'missed', 'FP-15: two Spaces: in the one whose prayers came earlier, an ordinary day');
select is(pg_temp.close(9, '2027-03-10', pg_temp.s2()), 'perfect', 'FP-16: in the other, its own first day');
select is((select streak from public.member_stats where space_id = pg_temp.s() and user_id = pg_temp.u(7)), 1,
  'FP-17: the result counts like any other: the streak grows');

-- Telling them -------------------------------------------------------------------------------------------------------
select set_config('wmt.test_now', '2027-03-10 06:00+00', true);   -- 7am in Lagos
select private.queue_due_notifications();
select private.queue_due_notifications();
select is((select title || ' ' || body from public.notifications where user_id = pg_temp.u(1) and dedupe_key = 'prayers-first:2027-03-10'),
  'Your five daily prayers count from today Tick each one after you pray it.', 'FP-18: one notice that morning');
select is((select count(*)::int from public.notifications where user_id in (pg_temp.u(7), pg_temp.u(8)) and dedupe_key like 'prayers-first:%'), 0,
  'FP-19: none for someone whose first day it isn''t (paused, or Friday)');
select set_config('wmt.test_now', '2027-03-11 06:00+00', true);
select private.queue_due_notifications();
select is((select count(*)::int from public.notifications where user_id = pg_temp.u(1) and dedupe_key like 'prayers-first:%'), 1,
  'FP-20: and none the next morning');

select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(1), 'role', 'authenticated')::text, true);
set local role authenticated;
select set_config('wmt.test_now', '2027-03-10 12:00+00', true);
select is((public.my_day(pg_temp.s()) ->> 'prayers_first')::boolean, true, 'FP-21: Today knows it''s the first day, for its line');
select set_config('wmt.test_now', '2027-03-11 12:00+00', true);
select is((public.my_day(pg_temp.s()) ->> 'prayers_first')::boolean, false, 'FP-22: and not the next day');
reset role;

select * from finish();
rollback;
