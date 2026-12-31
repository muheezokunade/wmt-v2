-- PRAYERS-APART, trying to break branch 1 (Reviewer, #830 27 Dec c666: Claude 4). Made-up members in Space B (built-in
-- salah, members' own time zones), the rule from Wed 10 March 2027; Space N has no date set.
--   b1: five own actions; Asr paused on the 10th, one own action paused on the 11th (partial pauses, approved).
--   b2: a sister, five own (one set aside on excused days), excused 10 to 12 March.
--   b3: five own; their time zone moves from Lagos to Kuala Lumpur from 11 March.
--   b4: five own, Lagos: Isha ticked offline, once just before the lock and once just after.
--   b5: five own: 9 March, before the rule, closed, then recounted and late-ticked after it.
--   c1: five own, in Space N, which has no date.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(16);

select set_config('wmt.test_now', '2027-02-01 08:00+00', true);
create function pg_temp.u(t text) returns uuid language sql immutable as $$ select ('f9b00000-0000-4000-8000-0000000000' || t)::uuid $$;
create function pg_temp.sp(t text) returns uuid language sql immutable as $$ select ('f9b00000-0000-4000-8000-00000000' || t || 'a1')::uuid $$;

insert into auth.users (id, email) select pg_temp.u(t), 'pab-' || t || '@example.test' from unnest(array['b1','b2','b3','b4','b5','c1']) t;
update public.profiles set first_name = 'Member', time_zone = 'Africa/Lagos', gender = case when id = pg_temp.u('b2') then 'sister' else 'brother' end
 where id in (select pg_temp.u(t) from unnest(array['b1','b2','b3','b4','b5','c1']) t);
insert into public.spaces (id, slug, name) values (pg_temp.sp('bb'), 'pa-break', 'Break'), (pg_temp.sp('cc'), 'pa-nodate', 'No date');
insert into public.space_settings (space_id, salah_built_in, blocked_day_is_missed, miss_reflection_note, miss_buddy_note, use_member_time_zone)
values (pg_temp.sp('bb'), true, false, false, false, true), (pg_temp.sp('cc'), true, false, false, false, true);
insert into public.memberships (space_id, user_id, role)
select case when t = 'c1' then pg_temp.sp('cc') else pg_temp.sp('bb') end, pg_temp.u(t), 'member' from unnest(array['b1','b2','b3','b4','b5','c1']) t;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select gen_random_uuid(), m.space_id, m.user_id, date '2027-03-01', 'faith'::public.pillar, 'Goal', 30, 'days' from public.memberships m
 where m.space_id in (pg_temp.sp('bb'), pg_temp.sp('cc'));
insert into public.tasks (space_id, owner_id, goal_id, title, effective_from, excused)
select g.space_id, g.owner_id, g.id, 'Action ' || k, date '2027-03-01', (g.owner_id = pg_temp.u('b2') and k = 5)
  from public.goals g cross join generate_series(1, 5) k where g.space_id in (pg_temp.sp('bb'), pg_temp.sp('cc'));
update public.tasks set effective_from = date '2027-03-01' where builtin is not null and space_id in (pg_temp.sp('bb'), pg_temp.sp('cc'));
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.u('b2'), '2027-03-10', '2027-03-12');
update public.space_settings set prayers_apart_from = '2027-03-10' where space_id = pg_temp.sp('bb');

-- Tick own actions by title and prayers by name, on that day, at noon UTC.
create function pg_temp.tick(p_who text, p_day date, p_own text[], p_prayers text[]) returns void language plpgsql as $$
begin
  perform set_config('wmt.test_now', (p_day + time '12:00')::text || '+00', true);
  insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select t.space_id, t.id, t.owner_id, p_day, true, now(), gen_random_uuid()
    from public.tasks t
   where t.owner_id = pg_temp.u(p_who) and ((t.builtin is null and t.title = any (p_own)) or t.builtin = any (p_prayers))
  on conflict do nothing;
end $$;
create function pg_temp.close(t text, p_day date) returns text language plpgsql as $$
begin
  perform set_config('wmt.test_now', '2027-03-20 12:00+00', true);
  return private.close_member_day(case when t = 'c1' then pg_temp.sp('cc') else pg_temp.sp('bb') end, pg_temp.u(t), p_day)::text;
end $$;
create function pg_temp.stored(t text, p_day date) returns text language sql as $$
  select status || ' ' || tasks_done || '/' || tasks_total || case when must_missed then ' must' else '' end
    from public.day_results where user_id = pg_temp.u(t) and day = p_day
$$;
-- A tick that the phone kept offline, reaching us later: 'saved', or the reason it was refused.
create function pg_temp.offline(t text, p_prayer text, p_day date, p_ticked timestamptz, p_arrives timestamptz) returns text language plpgsql as $$
begin
  perform set_config('wmt.test_now', p_arrives::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(t), 'role', 'authenticated')::text, true);
  begin
    execute 'set local role authenticated';
    perform public.set_task_done((select id from public.tasks where owner_id = pg_temp.u(t) and (builtin = p_prayer or (builtin is null and title = p_prayer))), p_day, true,
                                 gen_random_uuid(), p_ticked, p_arrives);
    reset role;
    return 'saved';
  exception when others then
    return sqlerrm;
  end;
end $$;
create function pg_temp.five() returns text[] language sql immutable as $$ select array['fajr','dhuhr','asr','maghrib','isha'] $$;
create function pg_temp.own(n int) returns text[] language sql immutable as $$ select array(select 'Action ' || k from generate_series(1, n) k) $$;

-- 1. A pause that covers some actions --------------------------------------------------------------------------------
insert into public.pause_requests (space_id, user_id, start_day, end_day, effective_from, all_actions, series_ids, reason, status)
values (pg_temp.sp('bb'), pg_temp.u('b1'), '2027-03-10', '2027-03-10', '2027-03-10', false,
        array[(select series_id from public.tasks where owner_id = pg_temp.u('b1') and builtin = 'asr')], 'A made-up reason for this pause', 'approved'),
       (pg_temp.sp('bb'), pg_temp.u('b1'), '2027-03-11', '2027-03-11', '2027-03-11', false,
        array[(select series_id from public.tasks where owner_id = pg_temp.u('b1') and title = 'Action 1')], 'A made-up reason for this pause', 'approved');
select pg_temp.tick('b1', '2027-03-10', pg_temp.own(5), array['fajr','dhuhr','maghrib','isha']);
select isnt(pg_temp.close('b1', '2027-03-10'), 'missed', 'B-1: Asr paused and not ticked: the paused prayer can''t miss the day');
select is((select status from private.prayers_apart_judge(pg_temp.sp('bb'), pg_temp.u('b1'), '2027-03-10', false)) || ' '
          || (select due || ' ' || prayers_done from private.prayers_apart_judge(pg_temp.sp('bb'), pg_temp.u('b1'), '2027-03-10', false)),
          (select status from public.day_results where user_id = pg_temp.u('b1') and day = '2027-03-10') || ' '
          || (select due || ' ' || prayers_done from private.prayers_apart_judge(pg_temp.sp('bb'), pg_temp.u('b1'), '2027-03-10', false)),
  'B-2: what was stored is what the judge says');
select pg_temp.tick('b1', '2027-03-11', array['Action 2','Action 3','Action 4','Action 5'], pg_temp.five());
select is(pg_temp.close('b1', '2027-03-11') || ' ' || pg_temp.stored('b1', '2027-03-11'), 'perfect perfect 4/4',
  'B-3: one own action paused: 4 of 4 own, all five prayers: perfect');

-- 2. A sister on excused days ------------------------------------------------------------------------------------------
select pg_temp.tick('b2', '2027-03-11', pg_temp.own(4), '{}');
select is(pg_temp.close('b2', '2027-03-11') || ' ' || pg_temp.stored('b2', '2027-03-11'), 'perfect perfect 4/4',
  'B-4: excused, no prayer ticked, the action set aside not ticked, the other four done: perfect');
select pg_temp.tick('b2', '2027-03-13', pg_temp.own(5), '{}');
select is(pg_temp.close('b2', '2027-03-13'), 'missed', 'B-5: the day after excused days end, prayers are due again');
select is((select left_prayers from private.day_prayers where user_id = pg_temp.u('b2') and day = '2027-03-11'), '{}'::text[],
  'B-6: on an excused day nothing is kept as "left", not even for her');

-- 3. A time zone change ----------------------------------------------------------------------------------------------
update public.profiles set time_zone_next = 'Asia/Kuala_Lumpur', time_zone_from = '2027-03-11', time_zone_changed_at = '2027-03-05'
 where id = pg_temp.u('b3');
select pg_temp.tick('b3', '2027-03-11', pg_temp.own(5), array['fajr','dhuhr','asr','maghrib']);
-- Isha at 22:30 in Kuala Lumpur (14:30 UTC), before their 11pm lock there, offline, arriving the next morning.
select is(pg_temp.offline('b3', 'isha', '2027-03-11', '2027-03-11 14:30+00', '2027-03-12 01:00+00') || ' ' || pg_temp.stored('b3', '2027-03-11'),
  'saved perfect 5/5', 'B-7: new time zone: Isha ticked before their own lock counts');
select pg_temp.tick('b3', '2027-03-12', pg_temp.own(5), array['fajr','dhuhr','asr','maghrib']);
-- Isha at 23:30 in Kuala Lumpur (15:30 UTC), after their lock there, though still before 11pm in Lagos.
select is(pg_temp.offline('b3', 'isha', '2027-03-12', '2027-03-12 15:30+00', '2027-03-13 01:00+00') || ' ' || pg_temp.close('b3', '2027-03-12') || ' ' || pg_temp.stored('b3', '2027-03-12'),
  'day_locked missed missed 5/5 must', 'B-8: new time zone: Isha ticked after their own lock is refused and the day stays missed, though Lagos hadn''t locked');

-- 4. An offline prayer tick that comes after the lock ----------------------------------------------------------------
select pg_temp.tick('b4', '2027-03-11', pg_temp.own(5), array['fajr','dhuhr','asr','maghrib']);
select is(pg_temp.offline('b4', 'isha', '2027-03-11', '2027-03-11 21:50+00', '2027-03-12 07:00+00') || ' ' || pg_temp.stored('b4', '2027-03-11'),
  'saved perfect 5/5', 'B-9: ticked at 10:50pm Lagos with no signal, arriving the next morning: counts');
select pg_temp.tick('b4', '2027-03-12', pg_temp.own(5), array['fajr','dhuhr','asr','maghrib']);
select is(pg_temp.offline('b4', 'isha', '2027-03-12', '2027-03-12 22:10+00', '2027-03-13 07:00+00') || ' ' || pg_temp.close('b4', '2027-03-12') || ' ' || pg_temp.stored('b4', '2027-03-12'),
  'day_locked missed missed 5/5 must', 'B-10: ticked at 11:10pm Lagos, after the lock: refused, and the day stays missed');
select is((select count(*)::int from public.task_days d join public.tasks t on t.id = d.task_id
            where t.owner_id = pg_temp.u('b4') and t.builtin = 'isha' and d.day = '2027-03-12'), 0,
  'B-11: and nothing of that tick is kept');

-- 5. A day before the start date, recounted after it -----------------------------------------------------------------
select pg_temp.tick('b5', '2027-03-09', pg_temp.own(3), pg_temp.five());   -- 8 of 10 with the prayers in: met by the old rule
select is(pg_temp.close('b5', '2027-03-09') || ' ' || pg_temp.stored('b5', '2027-03-09'), 'met met 8/10',
  'B-12: 9 March, before the rule: prayers in the 80%, 8 of 10: met (own alone would be 3 of 5)');
select is(pg_temp.close('b5', '2027-03-09') || ' ' || pg_temp.stored('b5', '2027-03-09'), 'met met 8/10', 'B-13: recounted on the 20th: the same');
select is(pg_temp.offline('b5', 'Action 4', '2027-03-09', '2027-03-09 20:00+00', '2027-03-12 07:00+00') || ' ' || pg_temp.stored('b5', '2027-03-09') || ' / ' || coalesce((select 'kept' from private.day_prayers where user_id = pg_temp.u('b5') and day = '2027-03-09'), 'none'),
  'saved met 9/10 / none', 'B-14: an own action ticked offline on the 9th, arriving on the 12th: the old rule, 9 of 10, nothing in day_prayers');

-- 6. No date set -----------------------------------------------------------------------------------------------------
select pg_temp.tick('c1', '2027-03-11', pg_temp.own(3), pg_temp.five());
select is(pg_temp.close('c1', '2027-03-11') || ' ' || pg_temp.stored('c1', '2027-03-11'), 'met met 8/10', 'B-15: no date: the old rule, whatever the day');
select is((select count(*)::int from private.day_prayers where user_id = pg_temp.u('c1')), 0, 'B-16: and nothing in day_prayers');

select * from finish();
rollback;
