-- G-13: the month recap and review. Done when: month-end shows the recap within an hour of the
-- last day closing. Also HIT at 80% (DEC-11), days on track, the review saved privately, and the
-- month-review XP once when on time. Own rows only (F-09).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(11);

select set_config('wmt.test_now', '2027-03-31 12:00+00', true);   -- 13:00 on the last day, Lagos
insert into auth.users (id, email) values
  ('a1300000-0000-4000-8000-0000000000e1', 'g13-u1@example.test'),
  ('a1300000-0000-4000-8000-0000000000e2', 'g13-u2@example.test');
insert into public.spaces (id, slug, name) values ('a1300000-0000-4000-8000-0000000000a1', 'g13-month', 'Month');
insert into public.space_settings (space_id) values ('a1300000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id) values
  ('a1300000-0000-4000-8000-0000000000a1', 'a1300000-0000-4000-8000-0000000000e1'),
  ('a1300000-0000-4000-8000-0000000000a1', 'a1300000-0000-4000-8000-0000000000e2');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit, position) values
  ('a1300000-0000-4000-8000-0000000000b1', 'a1300000-0000-4000-8000-0000000000a1', 'a1300000-0000-4000-8000-0000000000e1', '2027-03-01', 'learning', 'Read', 10, 'sessions', 0),
  ('a1300000-0000-4000-8000-0000000000b2', 'a1300000-0000-4000-8000-0000000000a1', 'a1300000-0000-4000-8000-0000000000e1', '2027-03-01', 'health', 'Walk', 20, 'walks', 1);
insert into public.tasks (id, space_id, owner_id, goal_id, title, must, effective_from) values
  ('a1300000-0000-4000-8000-0000000000c1', 'a1300000-0000-4000-8000-0000000000a1', 'a1300000-0000-4000-8000-0000000000e1', 'a1300000-0000-4000-8000-0000000000b1', 'Read', false, '2027-03-01'),
  ('a1300000-0000-4000-8000-0000000000c2', 'a1300000-0000-4000-8000-0000000000a1', 'a1300000-0000-4000-8000-0000000000e1', 'a1300000-0000-4000-8000-0000000000b2', 'Walk', false, '2027-03-01');
-- Read ticked 8 days (80% of 10: HIT); Walk 5 (25% of 20: MISSED). Ticks made the evening of each day.
alter table public.task_days disable trigger task_days_lock;   -- AUD-01: history is seeded, not ticked
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select 'a1300000-0000-4000-8000-0000000000a1', 'a1300000-0000-4000-8000-0000000000c1', 'a1300000-0000-4000-8000-0000000000e1', d, true, d + time '18:00', gen_random_uuid()
  from generate_series('2027-03-20'::date, '2027-03-27'::date, interval '1 day') d;
alter table public.task_days enable trigger task_days_lock;
alter table public.task_days disable trigger task_days_lock;   -- AUD-01: history is seeded, not ticked
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select 'a1300000-0000-4000-8000-0000000000a1', 'a1300000-0000-4000-8000-0000000000c2', 'a1300000-0000-4000-8000-0000000000e1', d, true, d + time '18:00', gen_random_uuid()
  from generate_series('2027-03-20'::date, '2027-03-24'::date, interval '1 day') d;
alter table public.task_days enable trigger task_days_lock;
-- Her days: 18 met, 4 perfect, 6 missed, 2 on leave.
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct)
select 'a1300000-0000-4000-8000-0000000000a1', 'a1300000-0000-4000-8000-0000000000e1', '2027-03-01'::date + n,
       case when n < 18 then 'met' when n < 22 then 'perfect' when n < 28 then 'missed' else 'leave' end::public.day_status, 2, 2, 100
  from generate_series(0, 29) n;

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

select pg_temp.act_as('a1300000-0000-4000-8000-0000000000e1');
select is((public.month_recap('a1300000-0000-4000-8000-0000000000a1', '2027-03-01') ->> 'ready')::boolean, false, 'not ready before the last day closes');
select results_eq($$ select (j ->> 'days_on_track')::int, (j ->> 'days_counted')::int, (j ->> 'perfect_days')::int
                      from (select public.month_recap('a1300000-0000-4000-8000-0000000000a1', '2027-03-01') j) x $$,
  $$ values (22, 28, 4) $$, 'days on track of the days that counted (leave doesn''t count), and perfect days');
select results_eq($$ select g ->> 'title', (g ->> 'pct')::int, (g ->> 'hit')::boolean
                      from jsonb_array_elements(public.month_recap('a1300000-0000-4000-8000-0000000000a1', '2027-03-01') -> 'goals') g $$,
  $$ values ('Read', 80, true), ('Walk', 25, false) $$, 'each goal HIT at 80% of its target or more (DEC-11), else MISSED');

-- Within an hour of the last day's lock: ready.
select set_config('wmt.test_now', '2027-03-31 23:00+00', true);   -- 00:00 on 1 April, Lagos (lock 23:00 + 1 hour)
select is((public.month_recap('a1300000-0000-4000-8000-0000000000a1', '2027-03-01') ->> 'ready')::boolean, true, 'ready within an hour of the last day''s lock');

-- The review: on time, the XP once.
select is(public.save_month_review('a1300000-0000-4000-8000-0000000000a1', '2027-03-01', 'Mornings', 'Evenings', 'Phone away at 10'), true, 'saved on time');
select is(public.save_month_review('a1300000-0000-4000-8000-0000000000a1', '2027-03-01', 'Mornings', 'Evenings', 'Phone away at 9'), true, 'and edited');
select is((select count(*)::int from public.xp_ledger where user_id = 'a1300000-0000-4000-8000-0000000000e1' and reason = 'month_review'), 1,
  'month-review XP once');
select is(public.month_recap('a1300000-0000-4000-8000-0000000000a1', '2027-03-01') -> 'review' ->> 'change', 'Phone away at 9', 'the review shows in the recap');

-- Too early, and late.
select set_config('wmt.test_now', '2027-04-20 09:00+00', true);
select throws_ok($$ select public.save_month_review('a1300000-0000-4000-8000-0000000000a1', '2027-04-01', 'a', 'b', 'c') $$, 'P0001', 'too_early',
  'not before the last 3 days of the month');
select is(public.save_month_review('a1300000-0000-4000-8000-0000000000a1', '2027-03-01', 'late', 'late', 'late'), false, 'late: saved, but no XP');

-- Private.
select pg_temp.act_as('a1300000-0000-4000-8000-0000000000e2');
select is((select count(*)::int from public.month_reviews where user_id = 'a1300000-0000-4000-8000-0000000000e1'), 0, 'nobody else reads it');

select * from finish();
rollback;
