-- TASKS-ON-FAST (20270223025000, Reviewer #830 29 Dec 16:13): private.tasks_on gives exactly the answer it gave before, now
-- asking set_aside_reason only when a partial pause covers the day or the member is excused that day. The old function is
-- kept here as it was and compared, every member and every day of March: a sister excused for a week, one with a partial
-- pause, one with both, one whose excused days end early on the day a one-day pause starts, a full pause, a partial pause
-- of the five prayers, and a request still waiting. Own rows (5f8-*); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(12);

create function pg_temp.id(x text) returns uuid language sql as $$ select ('5f800000-0000-4000-8000-' || lpad(x, 12, '0'))::uuid $$;
-- private.tasks_on exactly as it was before 20270223025000.
create function pg_temp.old_tasks_on(p_space uuid, p_user uuid, p_day date) returns setof public.tasks
language sql stable as $$
  select x.*
    from public.tasks t
    left join public.goals g on g.id = t.goal_id
   cross join lateral jsonb_populate_record(t,
           case when t.builtin = 'dhuhr' and extract(isodow from p_day) = 5
                then jsonb_build_object('title', 'Jumu''ah or Dhuhr') else '{}'::jsonb end) x
   where t.space_id = p_space and t.owner_id = p_user
     and t.builtin is distinct from 'taraweeh'
     and (case when t.builtin is not null
               then coalesce((select s.salah_built_in from public.space_settings s where s.space_id = p_space), false)
               else g.month = date_trunc('month', p_day)::date and (g.dropped_from is null or p_day < g.dropped_from)
          end)
     and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)
     and (select private.shows_on(p_space, p_user, p_day))   -- RULES-FIRST
     -- EXCUSED-2 and PAUSE-REQUEST: an action set aside today (excused days, or an approved partial pause).
     and private.set_aside_reason(p_space, p_user, t.series_id, t.excused, p_day) is null
     and case t.schedule
           when 'daily' then true
           when 'weekdays' then extract(isodow from p_day) between 1 and 5
           else extract(dow from p_day)::smallint = any (t.days)
         end
$$;
create function pg_temp.ids_new(p_user text, p_day date) returns uuid[] language sql as $$
  select array_agg(t.id order by t.id) from private.tasks_on(pg_temp.id('a1'), pg_temp.id(p_user), p_day) t $$;
create function pg_temp.ids_old(p_user text, p_day date) returns uuid[] language sql as $$
  select array_agg(t.id order by t.id) from pg_temp.old_tasks_on(pg_temp.id('a1'), pg_temp.id(p_user), p_day) t $$;

-- Seven sisters in one space with the prayers built in, each with a goal of four daily actions, two of them excusable.
insert into auth.users (id, email) select pg_temp.id('e' || k), '5f8-' || k || '@example.test' from generate_series(1, 7) k;
update public.profiles set first_name = 'Sample', gender = 'sister', time_zone = 'Africa/Lagos' where id::text like '5f800000-%';
insert into public.spaces (id, slug, name) values (pg_temp.id('a1'), '5f8-tasks-on', 'Sample');
insert into public.space_settings (space_id, salah_built_in) values (pg_temp.id('a1'), true)
  on conflict (space_id) do update set salah_built_in = true;
select set_config('wmt.test_now', '2027-02-27 09:00+00', true);
insert into public.memberships (space_id, user_id, created_at)
select pg_temp.id('a1'), pg_temp.id('e' || k), '2027-02-27 09:00+00' from generate_series(1, 7) k;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select pg_temp.id('b' || k), pg_temp.id('a1'), pg_temp.id('e' || k), '2027-03-01', 'faith', 'Read', 31, 'days' from generate_series(1, 7) k;
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from, excused)
select pg_temp.id('c' || k || a), pg_temp.id('a1'), pg_temp.id('e' || k), pg_temp.id('b' || k), 'Action ' || a, '2027-03-01', a <= 2
from generate_series(1, 7) k, generate_series(1, 4) a;

-- e1 excused 5 to 11 March. e2 a partial pause of actions 1 and 3, 8 to 14. e3 both: excused 8 to 20, the pause 10 to 14.
-- e4 excused from the 10th, ended early on the 15th, and a one-day pause of action 3 on the 15th. e5 a full pause 3 to 9.
-- e6 a partial pause of her five prayers 3 to 6. e7 a pause request still waiting, 15 to 17.
insert into public.excused_periods (user_id, starts_on, ends_on, ended_early_on) values
  (pg_temp.id('e1'), '2027-03-05', '2027-03-12', null), (pg_temp.id('e3'), '2027-03-08', '2027-03-21', null),
  (pg_temp.id('e4'), '2027-03-10', '2027-03-18', '2027-03-15');
set local session_replication_role = replica;
insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, series_ids, reason, status, effective_from) values
  (pg_temp.id('a1'), pg_temp.id('e2'), '2027-03-08', '2027-03-14', false,
   (select array_agg(series_id) from public.tasks where id in (pg_temp.id('c21'), pg_temp.id('c23'))), 'A sample reason for the test', 'approved', '2027-03-08'),
  (pg_temp.id('a1'), pg_temp.id('e3'), '2027-03-10', '2027-03-14', false,
   (select array_agg(series_id) from public.tasks where id in (pg_temp.id('c33'), pg_temp.id('c34'))), 'A sample reason for the test', 'approved', '2027-03-10'),
  (pg_temp.id('a1'), pg_temp.id('e4'), '2027-03-15', '2027-03-15', false,
   (select array_agg(series_id) from public.tasks where id = pg_temp.id('c43')), 'A sample reason for the test', 'approved', '2027-03-15'),
  (pg_temp.id('a1'), pg_temp.id('e5'), '2027-03-03', '2027-03-09', true, '{}', 'A sample reason for the test', 'approved', '2027-03-03'),
  (pg_temp.id('a1'), pg_temp.id('e6'), '2027-03-03', '2027-03-06', false,
   (select array_agg(series_id) from public.tasks where owner_id = pg_temp.id('e6') and builtin in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha')),
   'A sample reason for the test', 'approved', '2027-03-03'),
  (pg_temp.id('a1'), pg_temp.id('e7'), '2027-03-15', '2027-03-17', false,
   (select array_agg(series_id) from public.tasks where id = pg_temp.id('c71')), 'A sample reason for the test', 'waiting', null);
insert into public.pauses (space_id, user_id, start_day, end_day) values (pg_temp.id('a1'), pg_temp.id('e5'), '2027-03-03', '2027-03-09');
set local session_replication_role = origin;

create temp table cmp as
select k, d::date as day, pg_temp.ids_old('e' || k, d::date) as old, pg_temp.ids_new('e' || k, d::date) as new
from generate_series(1, 7) k, generate_series(date '2027-03-01', date '2027-03-31', interval '1 day') d;

select is((select count(*)::int from cmp where old is distinct from new), 0, 'every member, every day of March: the same actions as before');
select is((select count(*)::int from cmp), 217, 'seven members, 31 days');
-- And what that answer is, so "the same" isn't the same mistake twice.
select is((select count(*)::int from cmp where k = 1 and cardinality(new) = 7), 7, 'e1: her two excusable actions set aside on her 7 excused days');
select is((select count(*)::int from cmp where k = 1 and cardinality(new) = 9), 24, 'e1: all nine (four actions, five prayers) on the other 24');
select is((select count(*)::int from cmp where k = 2 and cardinality(new) = 7), 7, 'e2: the two paused actions set aside 8 to 14 March');
select ok((select new from cmp where k = 2 and day = '2027-03-10') @> array[pg_temp.id('c22'), pg_temp.id('c24')]
          and not (select new from cmp where k = 2 and day = '2027-03-10') && array[pg_temp.id('c21'), pg_temp.id('c23')],
  'e2: the actions that aren''t paused stay');
select is((select string_agg(coalesce(cardinality(new), 0)::text, ',' order by day) from cmp where k = 3 and day between '2027-03-07' and '2027-03-21'),
  '9,7,7,0,0,0,0,0,7,7,7,7,7,7,9',
  'e3: excused from the 8th; with the pause on top (10 to 14) nothing of hers is left, so her prayers rest too; all back on the 21st');
select is((select string_agg(cardinality(new)::text, ',' order by day) from cmp where k = 4 and day between '2027-03-09' and '2027-03-16'),
  '9,7,7,7,7,7,8,9', 'e4: excused 10 to 14 (ended early on the 15th), then one action paused on the 15th only');
select is((select count(distinct cardinality(new))::int from cmp where k = 5), 1, 'e5: a full pause takes nothing out of tasks_on (it''s handled elsewhere), as before');
select is((select string_agg(cardinality(new)::text, ',' order by day) from cmp where k = 6 and day between '2027-03-02' and '2027-03-07'),
  '9,4,4,4,4,9', 'e6: her five prayers paused 3 to 6 March');
select is((select count(distinct cardinality(new))::int from cmp where k = 7), 1, 'e7: a request still waiting sets nothing aside');

select ok(position('private.set_aside_reason(p_space, p_user, t.series_id, t.excused, p_day) is null)' in
                   pg_get_functiondef('private.tasks_on(uuid, uuid, date)'::regprocedure)) > 0
          and position('(select private.is_excused(p_user, p_day))' in pg_get_functiondef('private.tasks_on(uuid, uuid, date)'::regprocedure)) > 0,
  'set_aside_reason only after the cheap test');

select * from finish();
rollback;
