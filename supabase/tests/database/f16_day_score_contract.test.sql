-- F-16 (#269), known debt 3: the day score lives in two places, the engine (private.close_member_day,
-- the real result) and the app's score() (src/lib/today.ts, the instant ring and "On track"). This file
-- holds ONE table of cases. Here the real engine closes each case's day and must give the expected
-- status; src/lib/score.contract.test.ts reads the same table from this file and asserts score() gives
-- the same verdict. Change a rule in one place only and one of the two goes red.
-- Each case: 5 actions (one is a MUST), "done" of them ticked, the MUST ticked or not, in a Space where
-- an open MUST fails the day ("rule": true, the default) or not. Synthetic rows only; rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(1);

select set_config('wmt.score_cases', $cases$[
  {"case": "all five", "rule": true, "done": 5, "must_done": true, "expect": "perfect"},
  {"case": "80% with the MUST", "rule": true, "done": 4, "must_done": true, "expect": "met"},
  {"case": "80% without the MUST", "rule": true, "done": 4, "must_done": false, "expect": "missed"},
  {"case": "60% with the MUST", "rule": true, "done": 3, "must_done": true, "expect": "missed"},
  {"case": "none", "rule": true, "done": 0, "must_done": false, "expect": "missed"},
  {"case": "80% without the MUST, rule off", "rule": false, "done": 4, "must_done": false, "expect": "met"},
  {"case": "60% without the MUST, rule off", "rule": false, "done": 3, "must_done": false, "expect": "missed"}
]$cases$, true);

insert into auth.users (id, email) values
  ('f1600000-0000-4000-8000-0000000000e1', 'f16-on@example.test'),
  ('f1600000-0000-4000-8000-0000000000e2', 'f16-off@example.test');
insert into public.spaces (id, slug, name) values
  ('f1600000-0000-4000-8000-0000000000a1', 'f16-rule-on', 'MUST rule on'),
  ('f1600000-0000-4000-8000-0000000000a2', 'f16-rule-off', 'MUST rule off');
-- Scoring alone: no missed-day items, no blocking, 80%.
insert into public.space_settings (space_id, daily_standard_pct, non_negotiable_miss_is_missed_day, miss_reflection_note, miss_buddy_note, blocked_day_is_missed)
values ('f1600000-0000-4000-8000-0000000000a1', 80, true, false, false, false),
       ('f1600000-0000-4000-8000-0000000000a2', 80, false, false, false, false);
insert into public.memberships (space_id, user_id, created_at) values
  ('f1600000-0000-4000-8000-0000000000a1', 'f1600000-0000-4000-8000-0000000000e1', '2027-03-01 12:00+00'),
  ('f1600000-0000-4000-8000-0000000000a2', 'f1600000-0000-4000-8000-0000000000e2', '2027-03-01 12:00+00');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('f1600000-0000-4000-8000-0000000000b1', 'f1600000-0000-4000-8000-0000000000a1', 'f1600000-0000-4000-8000-0000000000e1', '2027-03-01', 'faith', 'Goal', 150, 'actions'),
  ('f1600000-0000-4000-8000-0000000000b2', 'f1600000-0000-4000-8000-0000000000a2', 'f1600000-0000-4000-8000-0000000000e2', '2027-03-01', 'faith', 'Goal', 150, 'actions');
-- Five daily actions each from 10 March; action 1 is the MUST. Task ids: …c<space><n>.
insert into public.tasks (id, space_id, owner_id, goal_id, title, must, effective_from)
select ('f1600000-0000-4000-8000-0000000000c' || s || n)::uuid, ('f1600000-0000-4000-8000-0000000000a' || s)::uuid,
       ('f1600000-0000-4000-8000-0000000000e' || s)::uuid, ('f1600000-0000-4000-8000-0000000000b' || s)::uuid,
       'Action ' || n, n = 1, '2027-03-10'
  from generate_series(1, 2) s, generate_series(1, 5) n;

-- Each case on its own day: tick as the member during the day, then close it with the real engine after the lock.
create temp table cases as
select (c.ord - 1)::int as i, c.v ->> 'case' as name, (c.v ->> 'rule')::boolean as rule, (c.v ->> 'done')::int as done,
       (c.v ->> 'must_done')::boolean as must_done, c.v ->> 'expect' as expect,
       ('2027-03-10'::date + (c.ord - 1)::int) as day
  from jsonb_array_elements(current_setting('wmt.score_cases')::jsonb) with ordinality as c (v, ord);
grant select on cases to authenticated;

create function pg_temp.run_case(p_rule boolean, p_day date, p_done int, p_must_done boolean) returns void
language plpgsql as $$
declare
  s text := case when p_rule then '1' else '2' end;
  v_ticks int[] := case when p_must_done then array(select g from generate_series(1, p_done) g)
                        else array(select g from generate_series(2, p_done + 1) g) end;
  n int;
begin
  perform set_config('wmt.test_now', (p_day::text || ' 11:00+00'), true);   -- midday in Lagos
  perform set_config('request.jwt.claims', json_build_object('sub', 'f1600000-0000-4000-8000-0000000000e' || s, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  foreach n in array v_ticks loop
    perform public.set_task_done(('f1600000-0000-4000-8000-0000000000c' || s || n)::uuid, p_day, true, gen_random_uuid(), null);
  end loop;
  execute 'reset role';
  perform set_config('wmt.test_now', ((p_day + 1)::text || ' 12:00+00'), true);   -- after the 23:00 lock
  perform private.close_member_day(('f1600000-0000-4000-8000-0000000000a' || s)::uuid, ('f1600000-0000-4000-8000-0000000000e' || s)::uuid, p_day);
end $$;

select pg_temp.run_case(rule, day, done, must_done) from cases order by i;

select results_eq(
  $$ select c.name, r.status::text from cases c
       join public.day_results r on r.day = c.day
        and r.user_id = case when c.rule then 'f1600000-0000-4000-8000-0000000000e1'::uuid else 'f1600000-0000-4000-8000-0000000000e2'::uuid end
      order by c.i $$,
  $$ select name, expect from cases order by i $$,
  'the day engine gives every case in the shared table its expected status');

select * from finish();
rollback;
