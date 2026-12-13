-- F-20 part 2 (#273): the reminders job works per Space. One synthetic member belongs to three Spaces
-- in three zones and gets each Space's own reminder at that Space's local time. Before the fix,
-- reminders were deduplicated per member and day only, so a second Space's morning plan was dropped.
--
--   Space A  Lagos (UTC+1)          lock 23:00  standard 80%
--   Space B  Cairo (UTC+2)          lock 22:00  standard 60%
--   Space C  Los Angeles (UTC-8)    lock 22:00  standard 100%
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(7);

insert into auth.users (id, email) values
  ('f2100000-0000-4000-8000-000000000001', 'f21-multi@example.test'),
  ('f2100000-0000-4000-8000-000000000002', 'f21-lagos-only@example.test');

insert into public.spaces (id, slug, name) values
  ('f2100000-0000-4000-8000-00000000000a', 'f21-lagos', 'F21 Lagos'),
  ('f2100000-0000-4000-8000-00000000000b', 'f21-cairo', 'F21 Cairo'),
  ('f2100000-0000-4000-8000-00000000000c', 'f21-pacific', 'F21 Pacific');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone, lock_time, daily_standard_pct,
                                   miss_reflection_note, miss_buddy_note, blocked_day_is_missed) values
  ('f2100000-0000-4000-8000-00000000000a', 'Africa/Lagos', false, '23:00', 80, false, false, false),
  ('f2100000-0000-4000-8000-00000000000b', 'Africa/Cairo', false, '22:00', 60, false, false, false),
  ('f2100000-0000-4000-8000-00000000000c', 'America/Los_Angeles', false, '22:00', 100, false, false, false);
insert into public.memberships (space_id, user_id, role, created_at)
select ('f2100000-0000-4000-8000-00000000000' || s)::uuid, 'f2100000-0000-4000-8000-000000000001'::uuid, 'member'::public.space_role,
       '2027-03-01 12:00+00'::timestamptz
  from unnest(array['a', 'b', 'c']) s
union all
select 'f2100000-0000-4000-8000-00000000000a'::uuid, 'f2100000-0000-4000-8000-000000000002'::uuid, 'member'::public.space_role,
       '2027-03-01 12:00+00'::timestamptz;

-- In each Space the multi-Space member has a goal with three daily actions named after the Space.
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select ('f2100000-0000-4000-8000-0000000001' || s || '0')::uuid, ('f2100000-0000-4000-8000-00000000000' || s)::uuid,
       'f2100000-0000-4000-8000-000000000001', '2027-03-01', 'faith', 'Pray on time', 90, 'prayers'
  from unnest(array['a', 'b', 'c']) s;
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from)
select ('f2100000-0000-4000-8000-0000000002' || s || n)::uuid, ('f2100000-0000-4000-8000-00000000000' || s)::uuid,
       'f2100000-0000-4000-8000-000000000001', ('f2100000-0000-4000-8000-0000000001' || s || '0')::uuid,
       upper(s) || ' action ' || n, '2027-03-09'
  from unnest(array['a', 'b', 'c']) s, generate_series(1, 3) n;
-- The Lagos-only member: one action, so the job's ordinary path is shown working too.
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('f2100000-0000-4000-8000-0000000001d0', 'f2100000-0000-4000-8000-00000000000a', 'f2100000-0000-4000-8000-000000000002',
   '2027-03-01', 'faith', 'Read', 30, 'pages');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from) values
  ('f2100000-0000-4000-8000-0000000002d1', 'f2100000-0000-4000-8000-00000000000a', 'f2100000-0000-4000-8000-000000000002',
   'f2100000-0000-4000-8000-0000000001d0', 'Read 1 page', '2027-03-09');

create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
-- The multi-Space member's reminders, as (Space slug, kind), in a fixed order.
create function pg_temp.reminders() returns table (space text, kind text) language sql security definer as $$
  select sp.slug, n.kind from public.notifications n join public.spaces sp on sp.id = n.space_id
   where n.user_id = 'f2100000-0000-4000-8000-000000000001' and n.kind in ('morning', 'nudge', 'last_call')
   order by sp.slug, n.kind
$$;

-- 10 March 2027, 04:35 UTC: 05:35 in Lagos and 06:35 in Cairo (both in the 05:30 to 09:00 morning
-- window), and 20:35 on the 9th in Los Angeles (the 20:00 to 21:00 nudge window, 0 of 3 done).
select pg_temp.at('2027-03-10 04:35+00');
select private.queue_due_notifications();

select results_eq($$ select space, kind from pg_temp.reminders() $$,
  $$ values ('f21-cairo', 'morning'), ('f21-lagos', 'morning'), ('f21-pacific', 'nudge') $$,
  'a member of three Spaces gets each Space''s own reminder for its own local time');

select is((select body from public.notifications
            where user_id = 'f2100000-0000-4000-8000-000000000001' and space_id = 'f2100000-0000-4000-8000-00000000000b' and kind = 'morning'),
  '3 actions today. First up: B action 1.', 'the Cairo morning plan lists the Cairo Space''s own actions');
select is((select body from public.notifications
            where user_id = 'f2100000-0000-4000-8000-000000000001' and space_id = 'f2100000-0000-4000-8000-00000000000a' and kind = 'morning'),
  '3 actions today. First up: A action 1.', 'and the Lagos one the Lagos Space''s');
select is((select count(*)::int from public.notifications
            where user_id = 'f2100000-0000-4000-8000-000000000002' and kind = 'morning'), 1,
  'a member of one Space still gets one morning plan');

-- 15 minutes later the job runs again: nothing is sent twice in any Space.
select pg_temp.at('2027-03-10 04:50+00');
select private.queue_due_notifications();
select is((select count(*)::int from pg_temp.reminders()), 3, 'a second run sends nothing twice in any Space');

-- 21:05 UTC: 22:05 in Lagos, its last hour before the 23:00 lock (0 of 3 done). Cairo locked at 20:00 UTC.
select pg_temp.at('2027-03-10 21:05+00');
select private.queue_due_notifications();
select is((select count(*)::int from pg_temp.reminders() where kind = 'last_call'), 1,
  'only Lagos sends its lock warning at 22:05 Lagos time');

-- 05:05 UTC on the 11th: 21:05 on the 10th in Los Angeles, its last hour before 22:00. The Pacific Space
-- sends its own warning, though the Lagos Space already sent one keyed to the same date.
select pg_temp.at('2027-03-11 05:05+00');
select private.queue_due_notifications();
select results_eq($$ select space from pg_temp.reminders() where kind = 'last_call' $$,
  $$ values ('f21-lagos'), ('f21-pacific') $$, 'each Space sends its own lock warning for the 10th');

select * from finish();
rollback;
