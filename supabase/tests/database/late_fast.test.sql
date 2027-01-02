-- LATE-FAST (20270222997570, Reviewer #830 29 Dec 15:43): the Missed days page's "late" part gives exactly the answer it gave
-- before, now with each member's time zone worked out once instead of private.lock_at twice per tick. The old query is kept
-- here as it was and compared with the page's whole "late" list: a member in another time zone, one where the clocks change,
-- a phone that was offline, an untick, someone with ticks but no membership row, a lock at 01:00, 02:00 and 23:00, and a
-- space with no settings row. Own rows (5f7-*); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(14);

create function pg_temp.id(x text) returns uuid language sql as $$ select ('5f700000-0000-4000-8000-0000000000' || x)::uuid $$;
-- The "late" part exactly as it was before 20270222997570 (20270222918000_sync_later_b.sql), with private.lock_at per tick.
create function pg_temp.old_late(p_space uuid) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object('day', l.day, 'ticks', l.n, 'made_from', l.made_from, 'made_to', l.made_to,
             'arrived', l.arrived,
             'status', case when r.status in ('met', 'perfect') then 'counts' when r.status = 'missed' then 'missed' end, 'member', jsonb_build_object('id', l.owner_id, 'first_name', p.first_name))
             order by l.arrived desc, p.first_name), '[]'::jsonb)
           from (select t.owner_id, t.day, count(*)::int as n, min(t.ticked_at) as made_from, max(t.ticked_at) as made_to, max(t.synced_at) as arrived
                   from public.task_days t
                  where t.space_id = p_space and t.synced_at > private.rules_now() - interval '90 days'
                    and t.done and t.ticked_at < private.lock_at(t.space_id, t.owner_id, t.day)
                    and t.synced_at > private.lock_at(t.space_id, t.owner_id, t.day)
                  group by t.owner_id, t.day) l
           join public.profiles p on p.id = l.owner_id
           left join public.day_results r on r.space_id = p_space and r.user_id = l.owner_id and r.day = l.day $$;
-- The page's own "late" list, as the space's admin sees it.
create function pg_temp.new_late(p_space uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('e9'), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  execute format('create temp table late_%s as select public.missed_days_for_admin(%L) -> ''late'' as late', replace(p_space::text, '-', '_'), p_space);
  execute 'reset role';
end $$;
create function pg_temp.got(p_space uuid) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  execute format('select late from late_%s', replace(p_space::text, '-', '_')) into v;
  return v;
end $$;

-- Three spaces: lock at 23:00 with members' own time zones; no settings row (23:00); lock at 01:00. ---------------------------
insert into auth.users (id, email) select pg_temp.id('e' || k), '5f7-' || k || '@example.test' from generate_series(1, 9) k;
update public.profiles set first_name = 'Sample ' || right(id::text, 1), time_zone = 'Africa/Lagos' where id::text like '5f700000-%';
update public.profiles set time_zone = 'America/New_York' where id = pg_temp.id('e2');
update public.profiles set time_zone = 'Europe/London' where id = pg_temp.id('e3');
insert into public.spaces (id, slug, name) values
  (pg_temp.id('a1'), '5f7-own-zones', 'Sample One'), (pg_temp.id('a2'), '5f7-no-settings', 'Sample Two'),
  (pg_temp.id('a3'), '5f7-one-am', 'Sample Three');
insert into public.space_settings (space_id, use_member_time_zone, lock_time) values
  (pg_temp.id('a1'), true, '23:00'), (pg_temp.id('a3'), false, '01:00');
delete from public.space_settings where space_id = pg_temp.id('a2');
insert into public.memberships (space_id, user_id, role, created_at)
select s, pg_temp.id('e' || k), case when k = 9 then 'admin' else 'member' end::public.space_role, '2027-02-01 06:00+00'
from unnest(array[pg_temp.id('a1'), pg_temp.id('a2'), pg_temp.id('a3')]) s, generate_series(1, 9) k
where k <> 5;  -- e5 ticked in space 1 but has no membership row there (the per-tick time zone is kept for them)
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select pg_temp.id('b' || k), pg_temp.id('a1'), pg_temp.id('e' || k), '2027-03-01', 'health', 'Walk', 30, 'walks' from generate_series(1, 6) k;
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from)
select pg_temp.id('c' || k), pg_temp.id('a1'), pg_temp.id('e' || k), pg_temp.id('b' || k), 'Walk', '2027-03-01' from generate_series(1, 6) k;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  (pg_temp.id('f1'), pg_temp.id('a2'), pg_temp.id('e1'), '2027-03-01', 'faith', 'Read', 30, 'days'),
  (pg_temp.id('f2'), pg_temp.id('a3'), pg_temp.id('e1'), '2027-03-01', 'faith', 'Read', 30, 'days'),
  (pg_temp.id('f3'), pg_temp.id('a3'), pg_temp.id('e2'), '2027-03-01', 'faith', 'Read', 30, 'days');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from) values
  (pg_temp.id('d1'), pg_temp.id('a2'), pg_temp.id('e1'), pg_temp.id('f1'), 'Read', '2027-03-01'),
  (pg_temp.id('d2'), pg_temp.id('a3'), pg_temp.id('e1'), pg_temp.id('f2'), 'Read', '2027-03-01'),
  (pg_temp.id('d3'), pg_temp.id('a3'), pg_temp.id('e2'), pg_temp.id('f3'), 'Read', '2027-03-01');

-- The ticks as they reached us (written straight in: the lock rules aren't what's tested here). -------------------------------
set local session_replication_role = replica;
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, synced_at, mutation_id) values
  -- Lagos (lock 22:00 UTC): made 21:30 UTC, arrived 22:30 UTC: late. The next day it arrived on time: not late.
  (pg_temp.id('a1'), pg_temp.id('c1'), pg_temp.id('e1'), '2027-03-20', true, '2027-03-20 21:30+00', '2027-03-20 22:30+00', gen_random_uuid()),
  (pg_temp.id('a1'), pg_temp.id('c1'), pg_temp.id('e1'), '2027-03-21', true, '2027-03-21 21:30+00', '2027-03-21 21:31+00', gen_random_uuid()),
  -- An untick that arrived after the lock: never late.
  (pg_temp.id('a1'), pg_temp.id('c1'), pg_temp.id('e1'), '2027-03-22', false, '2027-03-22 21:30+00', '2027-03-22 22:30+00', gen_random_uuid()),
  -- A phone offline overnight: made at 20:00 Lagos, arrived at 08:00 the next morning.
  (pg_temp.id('a1'), pg_temp.id('c1'), pg_temp.id('e1'), '2027-03-23', true, '2027-03-23 19:00+00', '2027-03-24 07:00+00', gen_random_uuid()),
  -- New York (lock 23:00 there, 03:00 UTC the next day): made 22:50 New York, arrived 23:10: late. Under Lagos's lock it wouldn't
  -- be: the tick was made after 22:00 UTC.
  (pg_temp.id('a1'), pg_temp.id('c2'), pg_temp.id('e2'), '2027-03-20', true, '2027-03-21 02:50+00', '2027-03-21 03:10+00', gen_random_uuid()),
  -- London, the clocks go forward on 28 March 2027: the 27th locks at 23:00 GMT, the 28th at 23:00 BST (22:00 UTC).
  (pg_temp.id('a1'), pg_temp.id('c3'), pg_temp.id('e3'), '2027-03-27', true, '2027-03-27 22:59+00', '2027-03-27 23:01+00', gen_random_uuid()),
  (pg_temp.id('a1'), pg_temp.id('c3'), pg_temp.id('e3'), '2027-03-28', true, '2027-03-28 21:59+00', '2027-03-28 22:01+00', gen_random_uuid()),
  -- The same minutes on the 28th as on the 27th, after BST starts: made 22:59 UTC is after the lock, so not late.
  (pg_temp.id('a1'), pg_temp.id('c4'), pg_temp.id('e4'), '2027-03-28', true, '2027-03-28 22:59+00', '2027-03-28 23:01+00', gen_random_uuid()),
  -- Someone with ticks here but no membership row: their own time zone per tick, as before.
  (pg_temp.id('a1'), pg_temp.id('c5'), pg_temp.id('e5'), '2027-03-20', true, '2027-03-20 21:30+00', '2027-03-20 22:30+00', gen_random_uuid()),
  -- No settings row: 23:00 Lagos.
  (pg_temp.id('a2'), pg_temp.id('d1'), pg_temp.id('e1'), '2027-03-20', true, '2027-03-20 21:45+00', '2027-03-20 22:15+00', gen_random_uuid()),
  -- Lock at 01:00 (the day ends at 01:00 the next morning, the 02:00 rule): made 00:30 Lagos the next day, arrived 01:30: late.
  (pg_temp.id('a3'), pg_temp.id('d2'), pg_temp.id('e1'), '2027-03-20', true, '2027-03-20 23:30+00', '2027-03-21 00:30+00', gen_random_uuid()),
  -- The space's own zone (use_member_time_zone off): e2 in New York locks at 01:00 Lagos all the same. Made 00:40 Lagos,
  -- arrived 01:10 Lagos: late here; at 01:00 New York (05:00 UTC) it would have arrived in time.
  (pg_temp.id('a3'), pg_temp.id('d3'), pg_temp.id('e2'), '2027-03-20', true, '2027-03-20 23:40+00', '2027-03-21 00:10+00', gen_random_uuid());
set local session_replication_role = origin;
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct) values
  (pg_temp.id('a1'), pg_temp.id('e1'), '2027-03-20', 'met', 1, 1, 100), (pg_temp.id('a1'), pg_temp.id('e1'), '2027-03-23', 'missed', 1, 0, 0);

select set_config('wmt.test_now', '2027-04-02 09:00+00', true);
select pg_temp.new_late(pg_temp.id('a1'));
select pg_temp.new_late(pg_temp.id('a2'));
select pg_temp.new_late(pg_temp.id('a3'));

-- The same answer as before, whole. ---------------------------------------------------------------------------------------------
select is(pg_temp.got(pg_temp.id('a1')), pg_temp.old_late(pg_temp.id('a1')), 'members'' own zones: the whole late list is as before');
select is(pg_temp.got(pg_temp.id('a2')), pg_temp.old_late(pg_temp.id('a2')), 'no settings row: as before');
select is(pg_temp.got(pg_temp.id('a3')), pg_temp.old_late(pg_temp.id('a3')), 'a lock at 01:00: as before');

-- And what that answer is, so "the same" can't be two empty lists. -------------------------------------------------------------
create temp table a1 as select x from jsonb_array_elements(pg_temp.got(pg_temp.id('a1'))) x;
select is((select count(*)::int from a1), 6, 'six late days in the first space');
select ok(exists (select 1 from a1 where x #>> '{member,id}' = pg_temp.id('e1')::text and x ->> 'day' = '2027-03-20'),
  'a tick made before the Lagos lock that arrived after it');
select ok(not exists (select 1 from a1 where x #>> '{member,id}' = pg_temp.id('e1')::text and x ->> 'day' in ('2027-03-21', '2027-03-22')),
  'neither a tick that arrived in time nor an untick');
select is((select x ->> 'status' from a1 where x #>> '{member,id}' = pg_temp.id('e1')::text and x ->> 'day' = '2027-03-23'), 'missed',
  'the offline phone''s tick, with the day still missed');
select ok(exists (select 1 from a1 where x #>> '{member,id}' = pg_temp.id('e2')::text), 'New York''s own lock');
select is((select count(*)::int from a1 where x #>> '{member,id}' = pg_temp.id('e3')::text), 2, 'London on both sides of the clock change');
select ok(not exists (select 1 from a1 where x #>> '{member,id}' = pg_temp.id('e4')::text), 'after BST starts, 22:59 UTC is after the lock');
select ok(exists (select 1 from a1 where x #>> '{member,id}' = pg_temp.id('e5')::text), 'ticks without a membership row');
select is(jsonb_array_length(pg_temp.got(pg_temp.id('a2'))), 1, 'no settings row: 23:00');
select is(jsonb_array_length(pg_temp.got(pg_temp.id('a3'))), 2,
  'lock at 01:00 Lagos: both are late, the New York member''s too, because this space uses its own zone (in hers it wouldn''t be)');

-- The function now calls private.lock_at nowhere in its late part. -------------------------------------------------------------
select ok(position('private.lock_at(t.space_id, t.owner_id, t.day)' in pg_get_functiondef('public.missed_days_for_admin(uuid)'::regprocedure)) = 0,
  'no lock_at per tick');

select * from finish();
rollback;
