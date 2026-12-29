-- START-DAY (Reviewer, #830 28 Dec 17:09): goals saved early for January can be opened before the 1st. Locked until noon on
-- the last day; from then they can be changed or dropped like any goal; December's carry on beside them; a dropped one never
-- comes back with the carry-over. Synthetic people, the database's own clock (wmt.test_now). Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(16);

create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('5d7a0000-0000-4000-8000-00000000000' || n)::uuid $$;
create function pg_temp.be(n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', 'aal2')::text, true) $$;
create function pg_temp.sp() returns uuid language sql immutable as $$ select '5d7a0000-0000-4000-8000-0000000000a1'::uuid $$;

select pg_temp.at('2026-12-01 09:00+00');
insert into auth.users (id, email) select pg_temp.u(n), 'sdj-' || n || '@example.test' from generate_series(1, 2) n;
insert into public.spaces (id, slug, name) values (pg_temp.sp(), 'start-day-jan', 'Start day January');
insert into public.space_settings (space_id, salah_built_in) values (pg_temp.sp(), false);
insert into public.memberships (space_id, user_id, created_at, role) select pg_temp.sp(), pg_temp.u(n), '2026-12-01', 'member' from generate_series(1, 2) n;
-- December: one goal each, carried on at noon on the 31st.
insert into public.goals (space_id, owner_id, month, pillar, title, target_value, target_unit, created_at)
select pg_temp.sp(), pg_temp.u(n), '2026-12-01', 'faith', 'Duha', 30, 'days', '2026-12-01' from generate_series(1, 2) n;
insert into public.tasks (space_id, owner_id, goal_id, title, effective_from, created_at)
select space_id, owner_id, id, 'Pray Duha', '2026-12-01', '2026-12-01' from public.goals where space_id = pg_temp.sp();

create function pg_temp.goal(n int, p_title text, p_action text, p_id uuid default null) returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'space_id', pg_temp.sp(), 'month', '2027-01-01', 'pillar', 'learning', 'title', p_title,
    'why', '', 'target_value', 20, 'target_unit', 'days',
    'actions', jsonb_build_array(jsonb_build_object('id', (select t.id from public.tasks t where t.goal_id = p_id and t.effective_to is null limit 1),
      'title', p_action, 'schedule', 'daily', 'anchor', 'any_time', 'must', false))) $$;
create function pg_temp.save(n int, p jsonb) returns uuid language plpgsql as $$ begin
  perform pg_temp.be(n); return public.save_goal(p);
end $$;
create function pg_temp.jan(n int, p_title text) returns uuid language sql as $$
  select id from public.goals where owner_id = pg_temp.u(n) and month = '2027-01-01' and title = p_title $$;
create function pg_temp.today(n int, p_day date) returns text language sql as $$
  select coalesce(string_agg(title, ', ' order by title), 'none') from private.tasks_on(pg_temp.sp(), pg_temp.u(n), p_day) $$;
create function pg_temp.carry(n int) returns integer language sql as $$
  select private.carry_month(pg_temp.sp(), pg_temp.u(n), private.rules_now()) $$;

-- Wednesday 30th: both save two goals for January (START-DAY).
select pg_temp.at('2026-12-30 10:00+00');
select pg_temp.save(n, pg_temp.goal(n, 'Arabic', 'One lesson')), pg_temp.save(n, pg_temp.goal(n, 'Run', 'Run 3k')) from generate_series(1, 2) n;
select is((select count(*)::int from public.goals where space_id = pg_temp.sp() and month = '2027-01-01'), 4, 'saved on the 30th for January');

-- Before noon on the 31st they're locked, as this month's goals are.
select pg_temp.at('2026-12-31 10:30+00');
select pg_temp.be(1);
select throws_ok(format('select public.save_goal(%L::jsonb)', pg_temp.goal(1, 'Arabic, book 1', 'One lesson', pg_temp.jan(1, 'Arabic'))),
  'P0001', 'edit_window_closed', '11:30 on the 31st: a January goal can''t be changed yet');
select throws_ok(format('select public.drop_goal(%L)', pg_temp.jan(1, 'Run')), 'P0001', 'edit_window_closed', 'nor dropped');

-- Noon: the carry-over brings December's goal in beside the ones saved early.
select pg_temp.at('2026-12-31 11:05+00');
select is(pg_temp.carry(1), 1, 'noon: December''s goal carries on for 1');
select is((select string_agg(title, ', ' order by title) from public.goals where owner_id = pg_temp.u(1) and month = '2027-01-01' and dropped_from is null),
  'Arabic, Duha, Run', 'January: the two saved early and December''s');

-- 2 drops one at 12:01, after the carry-over has run for 1 but before it runs for 2.
select pg_temp.at('2026-12-31 11:01+00');
select pg_temp.be(2); select public.drop_goal(pg_temp.jan(2, 'Run'));
select pg_temp.at('2026-12-31 11:20+00');
select is(pg_temp.carry(2), 1, 'then the carry-over runs for 2');
select is((select string_agg(title, ', ' order by title) from public.goals where owner_id = pg_temp.u(2) and month = '2027-01-01' and dropped_from is null),
  'Arabic, Duha', 'December''s carried on; the dropped one isn''t back');

-- 12:30: 1 changes the title and the action of one, and drops the other.
select pg_temp.at('2026-12-31 11:30+00');
select lives_ok(format('select pg_temp.save(1, %L::jsonb)', pg_temp.goal(1, 'Arabic, book 1', 'Two lessons', pg_temp.jan(1, 'Arabic'))), '12:30 on the 31st: changed');
select is(pg_temp.jan(1, 'Arabic, book 1') is not null, true, 'the same goal, with its new title');
select pg_temp.be(1);
select lives_ok(format('select public.drop_goal(%L)', pg_temp.jan(1, 'Run')), 'and the other dropped');

-- The job runs every 15 minutes while planning is open: nothing dropped comes back.
select pg_temp.at('2026-12-31 11:45+00'); select pg_temp.carry(n) from generate_series(1, 2) n;
select pg_temp.at('2027-01-01 08:00+00'); select pg_temp.carry(n) from generate_series(1, 2) n;
select is((select string_agg(title, ', ' order by title) from public.goals where owner_id = pg_temp.u(1) and month = '2027-01-01' and dropped_from is null),
  'Arabic, book 1, Duha', 'after the next runs of the carry-over: still only these');
select is((select count(*)::int from public.goals where owner_id = pg_temp.u(1) and month = '2027-01-01'), 3, 'no copy was made of anything');

-- The 1st: Today has the changed one and December's, not the dropped one; the 31st itself as it was.
select is(pg_temp.today(1, '2027-01-01'), 'Pray Duha, Two lessons', '1 January for 1: the changed action and December''s');
select is(pg_temp.today(2, '2027-01-01'), 'One lesson, Pray Duha', '1 January for 2: the one kept and December''s');
select is(pg_temp.today(1, '2026-12-31'), 'Pray Duha', 'the 31st counts as it was');
select is((select count(*)::int from public.tasks t join public.goals g on g.id = t.goal_id
            where g.owner_id = pg_temp.u(1) and g.title = 'Run' and t.effective_from <= coalesce(t.effective_to, 'infinity')), 0, 'the dropped goal has no action left to count');

select * from finish();
rollback;
