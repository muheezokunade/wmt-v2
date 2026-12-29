-- SAVED-AT-MOVED (20270223028000, Reviewer #830 29 Dec 17:06): a missed day's own page gives no "saved at" for ticks that came
-- over with the move (first run: reached us at moved_at; a later run: the move's own mutation id), and still does for a real
-- tick saved late: a moved member's offline tick after the move, and anyone never moved. Own rows (5fb-*); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(6);

create function pg_temp.id(x text) returns uuid language sql as $$ select ('5fb00000-0000-4000-8000-' || lpad(x, 12, '0'))::uuid $$;
create function pg_temp.saved(p_user text, p_day text) returns text language plpgsql as $$
declare v jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(p_user), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v := public.missed_day_page(pg_temp.id('a1'), p_day::date);
  execute 'reset role';
  return (select string_agg(coalesce(x ->> 'saved_at', '-'), ',' order by x ->> 'title') from jsonb_array_elements(v -> 'tasks') x
           where x ->> 'state' = 'done');
end $$;

insert into auth.users (id, email) select pg_temp.id('e' || k), '5fb-' || k || '@example.test' from generate_series(1, 2) k;
update public.profiles set first_name = 'Sample', time_zone = 'Africa/Lagos' where id::text like '5fb00000-%';
insert into public.spaces (id, slug, name) values (pg_temp.id('a1'), '5fb-saved', 'Sample');
insert into public.space_settings (space_id) values (pg_temp.id('a1')) on conflict do nothing;
insert into public.memberships (space_id, user_id, created_at)
select pg_temp.id('a1'), pg_temp.id('e' || k), '2027-02-20 08:00+00' from generate_series(1, 2) k;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select pg_temp.id('b' || k), pg_temp.id('a1'), pg_temp.id('e' || k), '2027-03-01', 'faith', 'Read', 31, 'days' from generate_series(1, 2) k;
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from)
select pg_temp.id('c' || k || a), pg_temp.id('a1'), pg_temp.id('e' || k), pg_temp.id('b' || k), 'Action ' || a, '2027-03-01'
from generate_series(1, 2) k, generate_series(1, 3) a;

-- e1 was moved on 10 March at 23:00 Lagos: their old check-ins for 3 and 4 March came over then; the one for the 4th came
-- again with a later run on the 15th (only its mutation id tells).
-- As the move leaves a moved member: onboarding from the old app (so their days from before show).
insert into public.onboarding (space_id, user_id, step, focus, blockers, completed_at, from_old_app)
values (pg_temp.id('a1'), pg_temp.id('e1'), 6, '{}', '{}', '2027-03-10 22:00+00', true)
on conflict (space_id, user_id) do update set from_old_app = true, completed_at = excluded.completed_at;
insert into migration.id_map (old_table, old_id, new_id, moved_at)
values ('users', pg_temp.id('f1')::text, pg_temp.id('e1'), '2027-03-10 22:00+00');
insert into migration.old_checkins (id, goal_id, user_id, date, completed, updated_at) values
  (pg_temp.id('301'), gen_random_uuid(), pg_temp.id('f1'), '2027-03-03', true, '2027-03-03 19:00+00'),
  (pg_temp.id('302'), gen_random_uuid(), pg_temp.id('f1'), '2027-03-03', true, '2027-03-03 19:10+00'),
  (pg_temp.id('401'), gen_random_uuid(), pg_temp.id('f1'), '2027-03-04', true, '2027-03-04 19:00+00');
set local session_replication_role = replica;
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, synced_at, mutation_id) values
  (pg_temp.id('a1'), pg_temp.id('c11'), pg_temp.id('e1'), '2027-03-03', true, '2027-03-03 19:00+00', '2027-03-10 22:00+00', migration.stable_uuid('checkin:' || pg_temp.id('301'))),
  (pg_temp.id('a1'), pg_temp.id('c12'), pg_temp.id('e1'), '2027-03-03', true, '2027-03-03 19:10+00', '2027-03-10 22:00+00', migration.stable_uuid('checkin:' || pg_temp.id('302'))),
  (pg_temp.id('a1'), pg_temp.id('c11'), pg_temp.id('e1'), '2027-03-04', true, '2027-03-04 19:00+00', '2027-03-15 22:00+00', migration.stable_uuid('checkin:' || pg_temp.id('401'))),
  -- e1 after the move: ticked offline at 21:30 on the 12th, saved the next morning.
  (pg_temp.id('a1'), pg_temp.id('c11'), pg_temp.id('e1'), '2027-03-12', true, '2027-03-12 20:30+00', '2027-03-13 07:00+00', gen_random_uuid()),
  -- e2, never moved: the same.
  (pg_temp.id('a1'), pg_temp.id('c21'), pg_temp.id('e2'), '2027-03-12', true, '2027-03-12 20:30+00', '2027-03-13 07:00+00', gen_random_uuid());
set local session_replication_role = origin;
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct)
select pg_temp.id('a1'), pg_temp.id('e1'), d, 'missed'::public.day_status, 3, 1, 33 from unnest(array[date '2027-03-03', '2027-03-04', '2027-03-12']) d
union all select pg_temp.id('a1'), pg_temp.id('e2'), '2027-03-12', 'missed'::public.day_status, 3, 1, 33;
select set_config('wmt.test_now', '2027-03-20 09:00+00', true);

select is(pg_temp.saved('e1', '2027-03-03'), '-,-', 'a day before the move: no "saved at" for the copies of its first run');
select is(pg_temp.saved('e1', '2027-03-04'), '-', 'nor for a copy from a later run of the move');
select isnt(pg_temp.saved('e1', '2027-03-12'), '-', 'after the move, a tick saved the next morning still says when');
select isnt(pg_temp.saved('e2', '2027-03-12'), '-', 'never moved: as before');
select is(pg_temp.saved('e1', '2027-03-12'), pg_temp.saved('e2', '2027-03-12'), 'both say the same time');
select ok(position('c.mutation_id' in pg_get_functiondef('public.missed_day_page(uuid, date, uuid)'::regprocedure)) > 0, 'the page reads the mutation id');

select * from finish();
rollback;
