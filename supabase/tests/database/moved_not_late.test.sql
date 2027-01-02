-- MOVED-NOT-LATE (20270222997580, Reviewer #830 29 Dec 16:38): on the Missed days page, ticks that came over with the move
-- (the move's own mutation id for an old check-in, synced_at the moment of the move) aren't late; every other late tick still
-- is: a moved member's offline tick after the move, a tick of their own from before the move, one added by hand later, and
-- anyone never moved. The "missed" list is as before. Own rows (5f9-*); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(13);

create function pg_temp.id(x text) returns uuid language sql as $$ select ('5f900000-0000-4000-8000-' || lpad(x, 12, '0'))::uuid $$;
create function pg_temp.page() returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('e9'), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v := public.missed_days_for_admin(pg_temp.id('a1'));
  execute 'reset role';
  return v;
end $$;
-- The "missed" part as it was before 20270222997580, to compare with.
create function pg_temp.old_missed(p_space uuid) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'day', r.day, 'pct', r.pct, 'blocked', r.blocked, 'must_missed', r.must_missed, 'reason', private.missed_reason(r),
           'pardon_open', exists (select 1 from public.pardon_requests q where q.space_id = r.space_id and q.member_id = r.user_id and q.day = r.day and q.status = 'open'),
           'own', r.user_id = private.current_user_id(),
           'member', jsonb_build_object('id', r.user_id, 'first_name', p.first_name)) order by r.day desc, p.first_name, r.user_id), '[]'::jsonb)
    from public.day_results r join public.profiles p on p.id = r.user_id
   where r.space_id = p_space and r.status = 'missed' and r.day >= private.member_date(r.space_id, r.user_id) - 31 $$;
create function pg_temp.late(p_user text) returns setof jsonb language sql as $$
  select x from jsonb_array_elements(pg_temp.page() -> 'late') x where x #>> '{member,id}' = pg_temp.id(p_user)::text $$;

-- e1 to e5 in Lagos; e9 the admin. ---------------------------------------------------------------------------------------------
insert into auth.users (id, email) select pg_temp.id('e' || k), '5f9-' || k || '@example.test' from generate_series(1, 9) k;
update public.profiles set first_name = 'Sample ' || right(id::text, 1), time_zone = 'Africa/Lagos' where id::text like '5f900000-%';
insert into public.spaces (id, slug, name) values (pg_temp.id('a1'), '5f9-moved', 'Sample');
insert into public.space_settings (space_id) values (pg_temp.id('a1')) on conflict do nothing;
insert into public.memberships (space_id, user_id, role, created_at)
select pg_temp.id('a1'), pg_temp.id('e' || k), case when k = 9 then 'admin' else 'member' end::public.space_role, '2027-02-20 08:00+00'
from generate_series(1, 9) k where k <= 5 or k = 9;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select pg_temp.id('b' || k), pg_temp.id('a1'), pg_temp.id('e' || k), '2027-03-01', 'faith', 'Read', 31, 'days' from generate_series(1, 5) k;
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from)
select pg_temp.id('c' || k), pg_temp.id('a1'), pg_temp.id('e' || k), pg_temp.id('b' || k), 'Read', '2027-03-01' from generate_series(1, 5) k;
-- e2's second old account's goal became an action of its own, as the move does for each old goal.
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from)
values (pg_temp.id('c6'), pg_temp.id('a1'), pg_temp.id('e2'), pg_temp.id('b2'), 'Walk', '2027-03-01');

-- The move, on 10 March at 23:00 Lagos (22:00 UTC). e1 had one old account; e2 had two, joined into one; e3 had already
-- used the new app before the move. The old check-ins, 1 to 5 March, at 20:00 Lagos.
insert into migration.id_map (old_table, old_id, new_id, moved_at) values
  ('users', pg_temp.id('f1')::text, pg_temp.id('e1'), '2027-03-10 22:00+00'),
  ('users', pg_temp.id('f2')::text, pg_temp.id('e2'), '2027-03-10 22:00+00'),
  ('users', pg_temp.id('f3')::text, pg_temp.id('e2'), '2027-03-10 22:00+00'),
  ('users', pg_temp.id('f4')::text, pg_temp.id('e3'), '2027-03-10 22:00+00');
insert into migration.old_checkins (id, goal_id, user_id, date, completed, updated_at)
select pg_temp.id(lpad((100 * k + d)::text, 4, '0')), gen_random_uuid(), pg_temp.id('f' || k), ('2027-03-0' || d)::date, true,
       ('2027-03-0' || d || ' 19:00+00')::timestamptz
from generate_series(1, 4) k, generate_series(1, 5) d;
set local session_replication_role = replica;
-- The copies, as migration.run_steps writes them: the old time, the move's mutation id, synced_at the moment of the move.
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, synced_at, mutation_id)
select pg_temp.id('a1'), pg_temp.id('c' || case when c.user_id = pg_temp.id('f2') then '2' when c.user_id = pg_temp.id('f3') then '6'
                                               when c.user_id = pg_temp.id('f4') then '3' else '1' end),
       im.new_id, c.date, true, c.updated_at, '2027-03-10 22:00+00', migration.stable_uuid('checkin:' || c.id)
from migration.old_checkins c join migration.id_map im on im.old_table = 'users' and im.old_id = c.user_id::text
where c.user_id::text like '5f900000-%' and not (c.user_id = pg_temp.id('f3') and c.date in ('2027-03-01', '2027-03-02'));
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, synced_at, mutation_id) values
  -- e1, after the move: ticked offline on the 12th at 21:30 Lagos, synced the next morning. Late, and must show.
  (pg_temp.id('a1'), pg_temp.id('c1'), pg_temp.id('e1'), '2027-03-12', true, '2027-03-12 20:30+00', '2027-03-13 07:00+00', gen_random_uuid()),
  -- e3, in the new app before the move: a tick of her own on the 8th, made 22:30 Lagos, synced after the lock. Must show.
  (pg_temp.id('a1'), pg_temp.id('c3'), pg_temp.id('e3'), '2027-03-08', true, '2027-03-08 21:30+00', '2027-03-08 22:30+00', gen_random_uuid()),
  -- e4, never moved: a late tick on the 6th. Must show.
  (pg_temp.id('a1'), pg_temp.id('c4'), pg_temp.id('e4'), '2027-03-06', true, '2027-03-06 21:30+00', '2027-03-06 22:30+00', gen_random_uuid()),
  -- e5, never moved: a tick added by hand in a one-off on the 15th for the 7th (its own mutation id). It did arrive late.
  (pg_temp.id('a1'), pg_temp.id('c5'), pg_temp.id('e5'), '2027-03-07', true, '2027-03-07 19:00+00', '2027-03-15 10:00+00', gen_random_uuid());
-- e1's 9 March, copied by a later run of the move on the 15th (moved_at stays the first run's): only its mutation id tells.
insert into migration.old_checkins (id, goal_id, user_id, date, completed, updated_at)
values (pg_temp.id('109'), gen_random_uuid(), pg_temp.id('f1'), '2027-03-09', true, '2027-03-09 19:00+00');
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, synced_at, mutation_id)
values (pg_temp.id('a1'), pg_temp.id('c1'), pg_temp.id('e1'), '2027-03-09', true, '2027-03-09 19:00+00', '2027-03-15 22:00+00',
        migration.stable_uuid('checkin:' || pg_temp.id('109')));
-- e2's 4 March copy, changed by her in the app after the move (set_task_done gives it a new mutation id and synced_at).
update public.task_days set mutation_id = gen_random_uuid(), ticked_at = '2027-03-04 20:00+00', synced_at = '2027-03-11 08:00+00'
 where task_id = pg_temp.id('c2') and day = '2027-03-04';
set local session_replication_role = origin;
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct) values
  (pg_temp.id('a1'), pg_temp.id('e4'), '2027-03-06', 'missed', 1, 0, 0), (pg_temp.id('a1'), pg_temp.id('e1'), '2027-03-12', 'missed', 1, 0, 0),
  (pg_temp.id('a1'), pg_temp.id('e5'), '2027-02-01', 'missed', 1, 0, 0);
select set_config('wmt.test_now', '2027-03-20 09:00+00', true);

-- The copies aren't late. ------------------------------------------------------------------------------------------------------
select is((select count(*)::int from pg_temp.late('e1') x where x ->> 'day' between '2027-03-01' and '2027-03-05'), 0,
  'e1: none of the five days copied by the move shows as late');
select is((select count(*)::int from pg_temp.late('e2') x where x ->> 'day' <> '2027-03-04'), 0,
  'e2, two old accounts joined: none of the copies from either shows');
select is((select count(*)::int from pg_temp.late('e3') x where x ->> 'day' between '2027-03-01' and '2027-03-05'), 0,
  'e3, in the new app before the move: none of her copies shows');
-- Every real late tick still does. ---------------------------------------------------------------------------------------------
select ok(not exists (select 1 from pg_temp.late('e1') x where x ->> 'day' = '2027-03-09'),
  'e1: a copy from a later run of the move (not at moved_at) doesn''t show either');
select ok(exists (select 1 from pg_temp.late('e1') x where x ->> 'day' = '2027-03-12'),
  'e1: an offline tick after the move, synced the next morning, still shows');
select ok(exists (select 1 from pg_temp.late('e2') x where x ->> 'day' = '2027-03-04'),
  'e2: a copy she changed in the app later is hers, and shows when that change came late');
select ok(exists (select 1 from pg_temp.late('e3') x where x ->> 'day' = '2027-03-08'),
  'e3: her own late tick from before the move still shows');
select ok(exists (select 1 from pg_temp.late('e4') x where x ->> 'day' = '2027-03-06'), 'e4, never moved: shows');
select ok(exists (select 1 from pg_temp.late('e5') x where x ->> 'day' = '2027-03-07'),
  'e5: a tick added by hand later, with its own mutation id, shows: it did arrive after the lock');
select is((select count(*)::int from jsonb_array_elements(pg_temp.page() -> 'late')), 5, 'five late days in all, none of them copies');

-- Nothing in task_days changed, and the missed list is as before. ---------------------------------------------------------------
select is((select count(*)::int from public.task_days where owner_id::text like '5f900000-%' and synced_at = '2027-03-10 22:00+00'), 17,
  'the copies keep synced_at as the move wrote it');
select is(pg_temp.page() -> 'missed', pg_temp.old_missed(pg_temp.id('a1')), 'the missed list is the same as before');
select ok(position('im.moved_at = t.synced_at' in pg_get_functiondef('public.missed_days_for_admin(uuid)'::regprocedure)) > 0
          and position('migration.stable_uuid(''checkin:'' || o.id) = t.mutation_id' in pg_get_functiondef('public.missed_days_for_admin(uuid)'::regprocedure)) > 0
          and position('private.member_date(r.space_id, r.user_id) - 31' in pg_get_functiondef('public.missed_days_for_admin(uuid)'::regprocedure)) = 0,
  'the copies found once, and each member''s date once');

select * from finish();
rollback;
