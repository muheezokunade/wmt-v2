-- G-13 (part 2): the year Wrapped. Own rows only (F-09).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(4);

select set_config('wmt.test_now', '2027-12-31 12:00+00', true);
insert into auth.users (id, email) values ('a1310000-0000-4000-8000-0000000000e1', 'g13w-u1@example.test'), ('a1310000-0000-4000-8000-0000000000ef', 'g13w-out@example.test');
insert into public.spaces (id, slug, name) values ('a1310000-0000-4000-8000-0000000000a1', 'g13w-year', 'Year');
insert into public.memberships (space_id, user_id) values ('a1310000-0000-4000-8000-0000000000a1', 'a1310000-0000-4000-8000-0000000000e1');
-- March: 5 met, a missed day, 3 perfect, a leave day, 2 met: longest run 5 (leave doesn't break it: 3 + 2 = 5 too).
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct)
select 'a1310000-0000-4000-8000-0000000000a1', 'a1310000-0000-4000-8000-0000000000e1', '2027-03-01'::date + n,
       (array['met','met','met','met','met','missed','perfect','perfect','perfect','leave','met','met'])[n + 1]::public.day_status, 2, 2, 100
  from generate_series(0, 11) n;
insert into public.xp_ledger (space_id, user_id, amount, reason, key, day) values
  ('a1310000-0000-4000-8000-0000000000a1', 'a1310000-0000-4000-8000-0000000000e1', 1200, 'test', 'g13w-1', '2027-03-05'),
  ('a1310000-0000-4000-8000-0000000000a1', 'a1310000-0000-4000-8000-0000000000e1', 50, 'test', 'g13w-0', '2026-12-30');

select set_config('request.jwt.claims', json_build_object('sub', 'a1310000-0000-4000-8000-0000000000e1', 'role', 'authenticated')::text, true);
set local role authenticated;
select results_eq($$ select (j ->> 'days_on_track')::int, (j ->> 'days_counted')::int, (j ->> 'perfect_days')::int, (j ->> 'best_streak')::int
                      from (select public.wrapped('a1310000-0000-4000-8000-0000000000a1', 2027) j) x $$,
  $$ values (10, 11, 3, 5) $$, 'days on track of days counted, perfect days, and the longest run (leave neither breaks nor adds)');
select is((public.wrapped('a1310000-0000-4000-8000-0000000000a1', 2027) ->> 'xp')::int, 1200, 'XP earned in the year only');
select is(public.wrapped('a1310000-0000-4000-8000-0000000000a1', 2027) -> 'belts', '["yellow"]'::jsonb, 'belts reached in the year (1,200 XP: Yellow)');
reset role;
select set_config('request.jwt.claims', json_build_object('sub', 'a1310000-0000-4000-8000-0000000000ef', 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok($$ select public.wrapped('a1310000-0000-4000-8000-0000000000a1', 2027) $$, '42501', 'not_allowed', 'only members');
reset role;

select * from finish();
rollback;
