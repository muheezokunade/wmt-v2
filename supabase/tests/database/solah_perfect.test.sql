-- SOLAH-PERFECT (20270222997597): with space_settings.prayers_compulsory off, a prayer left unticked costs nobody a perfect day,
-- and nobody is told "Tick all five". Made-up members, the same seven in two groups: 'off' with the setting off, 'on' with it on.
-- The prayers stand apart from Wed 10 March 2027.
--   m1: five own actions.   m2: no own actions.   m3: a sister, five own, excused 10 to 15 March.   m4: a sister, excused, no own.
--   m5: five own, the prayers' first day is 10 March.   m6: five own, paused 8 to 12 March.   m7: five own, one of them a MUST.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(33);

select set_config('wmt.test_now', '2027-02-01 08:00+00', true);
create function pg_temp.sp(g text) returns uuid language sql immutable as $$ select case g when 'off' then 'f9759700-0000-4000-8000-0000000000a0' else 'f9759700-0000-4000-8000-0000000000a1' end::uuid $$;
create function pg_temp.u(g text, n int) returns uuid language sql immutable as $$ select ('f9759700-0000-4000-8000-0000000000' || case g when 'off' then 'b' else 'c' end || n)::uuid $$;
create temp table who as select g, n, pg_temp.sp(g) as space, pg_temp.u(g, n) as id from unnest(array['off', 'on']) g cross join generate_series(1, 7) n;

insert into auth.users (id, email) select id, 'solah-' || g || n || '@example.test' from who;
update public.profiles p set gender = case when w.n in (3, 4) then 'sister' else 'brother' end, first_name = 'Member', time_zone = 'Africa/Lagos' from who w where p.id = w.id;
insert into public.spaces (id, slug, name) values (pg_temp.sp('off'), 'solah-off', 'Solah off'), (pg_temp.sp('on'), 'solah-on', 'Solah on');
insert into public.space_settings (space_id, salah_built_in, blocked_day_is_missed, miss_reflection_note, miss_buddy_note, prayers_compulsory)
values (pg_temp.sp('off'), true, false, false, false, false), (pg_temp.sp('on'), true, false, false, false, true);
insert into public.memberships (space_id, user_id, role) select space, id, 'member' from who;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select gen_random_uuid(), space, id, date '2027-03-01', 'faith'::public.pillar, 'Goal', 30, 'days' from who where n not in (2, 4);
insert into public.tasks (space_id, owner_id, goal_id, title, effective_from, must)
select g.space_id, g.owner_id, g.id, 'Action ' || k, date '2027-03-01', k = 5 and w.n = 7
  from public.goals g join who w on w.id = g.owner_id cross join generate_series(1, 5) k;
update public.tasks t set effective_from = case when w.n = 5 then date '2027-03-10' else date '2027-03-01' end from who w where w.id = t.owner_id and t.builtin is not null;
insert into public.excused_periods (user_id, starts_on, ends_on) select id, '2027-03-10', '2027-03-15' from who where n in (3, 4);
insert into public.pauses (space_id, user_id, start_day, end_day) select space, id, '2027-03-08', '2027-03-12' from who where n = 6;
update public.space_settings set prayers_apart_from = '2027-03-10' where space_id in (pg_temp.sp('off'), pg_temp.sp('on'));

-- Tick the first p_own actions and the first p_prayers prayers, at noon that day, for that member in both groups.
create function pg_temp.tick(p_n int, p_day date, p_own int, p_prayers int) returns void language plpgsql as $$
begin
  perform set_config('wmt.test_now', (p_day + time '12:00')::text || '+00', true);
  insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select t.space_id, t.id, t.owner_id, p_day, true, now(), gen_random_uuid()
    from who w
    cross join lateral (select t.*, row_number() over (partition by t.builtin is null
                                                       order by array_position(array['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'], t.builtin), t.title) as k
                          from private.tasks_on(w.space, w.id, p_day) t) t
   where w.n = p_n and ((t.builtin is null and t.k <= p_own) or (t.builtin is not null and t.k <= p_prayers))
  on conflict do nothing;
end $$;
-- Close the day for that member in both groups: 'off / on'.
create function pg_temp.close(p_n int, p_day date) returns text language plpgsql as $$
begin
  perform set_config('wmt.test_now', '2027-03-20 12:00+00', true);
  perform private.close_member_day(space, id, p_day) from who where n = p_n;
  return (select string_agg(r.status || ' ' || r.tasks_done || '/' || r.tasks_total || ' ' || r.pct || '%' || case when r.must_missed then ' must' else '' end, ' / ' order by w.g)
            from who w join public.day_results r on r.space_id = w.space and r.user_id = w.id and r.day = p_day where w.n = p_n);
end $$;
create function pg_temp.kept(p_n int, p_day date) returns text language sql as $$
  select string_agg(d.due || ' ' || d.done || ' ' || d.compulsory, ' / ' order by w.g) from who w join private.day_prayers d on d.space_id = w.space and d.user_id = w.id and d.day = p_day where w.n = p_n
$$;

-- 1. The day ('setting off / setting on') ---------------------------------------------------------------------------
select pg_temp.tick(1, '2027-03-10', 5, 5); select pg_temp.tick(1, '2027-03-11', 5, 4); select pg_temp.tick(1, '2027-03-12', 5, 0);
select pg_temp.tick(1, '2027-03-13', 4, 0); select pg_temp.tick(1, '2027-03-14', 3, 5); select pg_temp.tick(1, '2027-03-09', 5, 4);
select is(pg_temp.close(1, '2027-03-10'), 'perfect 5/5 100% / perfect 5/5 100%', 'every action and all five: perfect either way');
select is(pg_temp.close(1, '2027-03-11'), 'perfect 5/5 100% / missed 5/5 100% must', 'every action, one prayer left: perfect with the setting off; missed with it on');
select is(pg_temp.close(1, '2027-03-12'), 'perfect 5/5 100% / missed 5/5 100% must', 'every action, no prayer ticked: the same');
select is(pg_temp.close(1, '2027-03-13'), 'met 4/5 80% / missed 4/5 80% must', 'four of five actions: met, never perfect');
select is(pg_temp.close(1, '2027-03-14'), 'missed 3/5 60% / missed 3/5 60%', 'under 80%: missed either way, all five ticked or not');
select is(pg_temp.close(1, '2027-03-09'), 'met 9/10 90% / met 9/10 90%', 'the day before the start date: the old rule, untouched');
select is(pg_temp.kept(1, '2027-03-11'), '5 4 false / 5 4 true', 'the member''s own row still says four of five were ticked');
select pg_temp.tick(7, '2027-03-10', 4, 0); select pg_temp.tick(7, '2027-03-11', 5, 0);
select is(pg_temp.close(7, '2027-03-10'), 'missed 4/5 80% must / missed 4/5 80% must', 'an own MUST left still misses the day');
select is(pg_temp.close(7, '2027-03-11'), 'perfect 5/5 100% / missed 5/5 100% must', 'the MUST done: perfect with the setting off');

-- 2. No own actions: still the prayers ------------------------------------------------------------------------------
select pg_temp.tick(2, '2027-03-10', 0, 5); select pg_temp.tick(2, '2027-03-11', 0, 2);
select is(pg_temp.close(2, '2027-03-10'), 'perfect 0/0 100% / perfect 0/0 100%', 'no own action, all five: perfect');
select is(pg_temp.close(2, '2027-03-11'), 'met 0/0 100% / missed 0/0 0% must', 'two of five: met with the setting off');
select is(pg_temp.close(2, '2027-03-12'), 'no_tasks 0/0 0% / missed 0/0 0% must', 'none: no_tasks with the setting off, as before this update');

-- 3. Excused days ---------------------------------------------------------------------------------------------------
select pg_temp.tick(3, '2027-03-10', 5, 0); select pg_temp.tick(3, '2027-03-11', 4, 0);
select is(pg_temp.close(3, '2027-03-10'), 'perfect 5/5 100% / perfect 5/5 100%', 'excused, every action: perfect either way');
select is(pg_temp.close(3, '2027-03-11'), 'met 4/5 80% / met 4/5 80%', 'excused, four of five: met either way');
select is(pg_temp.close(4, '2027-03-10'), 'perfect 0/0 100% / perfect 0/0 100%', 'excused with nothing of her own: as before');
select is(pg_temp.kept(3, '2027-03-10'), '0 0 false / 0 0 true', 'no prayer is due on an excused day');

-- 4. The prayers' first day: as before with the setting on or off ---------------------------------------------------
select pg_temp.tick(5, '2027-03-10', 5, 1); select pg_temp.tick(5, '2027-03-11', 5, 1);
select is(pg_temp.close(5, '2027-03-10'), 'perfect 5/5 100% / perfect 5/5 100%', 'their first day: perfect with prayers left, either way');
select is(pg_temp.close(5, '2027-03-11'), 'perfect 5/5 100% / missed 5/5 100% must', 'the day after: by the setting');

-- 5. A late tick that recounts a closed day -------------------------------------------------------------------------
select pg_temp.tick(1, '2027-03-15', 4, 4);
select is(pg_temp.close(1, '2027-03-15'), 'met 4/5 80% / missed 4/5 80% must', 'closed with an action and a prayer left');
set local session_replication_role = replica;   -- as the server saves a tick made before the lock that arrives after it
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select w.space, t.id, w.id, '2027-03-15', true, '2027-03-15 20:00+00', gen_random_uuid()
  from who w join public.tasks t on t.owner_id = w.id and t.title = 'Action 5' where w.n = 1;
set local session_replication_role = origin;
select is(pg_temp.close(1, '2027-03-15'), 'perfect 5/5 100% / missed 5/5 100% must', 'the last action arrives, the prayer still open: recounted to perfect with the setting off');
select is((select string_agg(x, ' / ') from (select (select count(*) from public.day_results r where r.user_id = w.id and r.day = '2027-03-15')::text as x from who w where w.n = 1 order by w.g) y),
  '1 / 1', 'and still one row for the day');

-- 6. Switching the setting back on brings the old rule back for days closed from then ---------------------------------
select pg_temp.tick(1, '2027-03-16', 5, 4);
update public.space_settings set prayers_compulsory = true where space_id = pg_temp.sp('off');
select is(pg_temp.close(1, '2027-03-16'), 'missed 5/5 100% must / missed 5/5 100% must', 'switched on: a prayer left misses the day again');
select is((select status::text from public.day_results where user_id = pg_temp.u('off', 1) and day = '2027-03-11'), 'perfect', 'and a day already closed is left alone');
update public.space_settings set prayers_compulsory = false where space_id = pg_temp.sp('off');

-- 7. The notices ------------------------------------------------------------------------------------------------------
create function pg_temp.morning(p_day date) returns void language plpgsql as $$
begin
  perform set_config('wmt.test_now', (p_day + time '06:30')::text || '+00', true);
  perform private.queue_due_notifications();
end $$;
create function pg_temp.sent(p_g text, p_n int, p_day date) returns text language sql as $$
  select coalesce(string_agg(n.title || ': ' || regexp_replace(n.body, 'First up: .*$', 'First up: …'), ' | ' order by n.dedupe_key), 'nothing')
    from public.notifications n where n.user_id = pg_temp.u(p_g, p_n)
     and n.dedupe_key in ('prayers-apart-day:' || p_day, 'prayers-first:' || p_day, 'morning:' || p_day)
$$;
select pg_temp.morning('2027-03-10');
select is(pg_temp.sent('on', 1, '2027-03-10'), 'Your five prayers stand on their own from today: Tick all five. Your 80% is your own actions only. 5 prayers and 5 actions today. First up: …', 'the start date, setting on: told, as before');
select is(pg_temp.sent('off', 1, '2027-03-10') like 'Your day is ready%: 5 prayers and 5 actions today. First up: …', true, 'setting off: only the morning plan, which would have been inside that notice');
select is(pg_temp.sent('off', 5, '2027-03-10'), 'Your five daily prayers start today: Tick each one after you pray it. 5 prayers and 5 actions today. First up: …', 'setting off: the prayers'' first day is still announced, carrying the plan');
select is((select count(*)::int from private.prayers_apart_told where space_id = pg_temp.sp('off')), 0, 'and nobody there is marked as told');
select pg_temp.morning('2027-03-13');
select is(pg_temp.sent('on', 6, '2027-03-13'), 'Your five prayers stand on their own now: Tick all five. Your 80% is your own actions only. 5 prayers and 5 actions today. First up: …', 'back from a pause, setting on: told, as before');
select is(pg_temp.sent('off', 6, '2027-03-13') like 'Your day is ready%: 5 prayers and 5 actions today. First up: …', true, 'back from a pause, setting off: only the morning plan');
select is((select count(*)::int from public.notifications where space_id = pg_temp.sp('off') and (title like '%stand on their own%' or body like '%Tick all five%')), 0, 'setting off: "Tick all five" is sent to nobody');
update public.space_settings set prayers_compulsory = true where space_id = pg_temp.sp('off');
select pg_temp.morning('2027-03-17');
select is(pg_temp.sent('off', 6, '2027-03-17') like 'Your five prayers stand on their own now: Tick all five.%', true, 'switched back on within the 90 days: told then');

-- 8. Nobody signed in can call either function ------------------------------------------------------------------------
select is(has_function_privilege('authenticated', 'private.prayers_apart_judge(uuid, uuid, date, boolean)', 'execute'), false, 'the judge stays closed to members');
select is(has_function_privilege('authenticated', 'private.queue_due_notifications()', 'execute'), false, 'so does the queue');

select * from finish();
rollback;
