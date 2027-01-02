-- MG-01 part 2, slice 2: migration.run_history closes migrated days with v2's engine, without new
-- obligations or day coins paid twice, brings old coins and her old belt (Dec-45: no XP), and the old app's
-- still-open obligations. Runs twice with the same result. Synthetic old rows; all rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(12);
-- The restore test runs this on a copy of a live group too: its free days aren't this test's. Rolls back.
delete from public.free_days;
-- The restore test runs this on a copy of a live group too: only this test's old records count. Rolls back.
do $$ declare t regclass; begin
  for t in select oid from pg_class where relnamespace = 'migration'::regnamespace and relkind = 'r' loop
    execute format('truncate %s cascade', t);
  end loop;
end $$;

select set_config('wmt.test_now', '2026-11-10 09:00+00', true);
insert into auth.users (id, email) values ('a9100000-0000-4000-8000-0000000000e1', 'mgh-zainab@example.test');
insert into migration.old_users (id, email, is_active) values ('b9100000-0000-4000-8000-000000000001', 'mgh-zainab@example.test', true);
insert into migration.old_user_profiles (user_id, display_name, gender) values ('b9100000-0000-4000-8000-000000000001', 'Zainab', 'female');
-- One daily action, 1 to 3 November: ticked on the 1st and 2nd, not on the 3rd.
insert into migration.old_goals (id, user_id, pillar, text, schedule, start_date, end_date) values
  ('b9100000-0000-4000-8000-0000000000c1', 'b9100000-0000-4000-8000-000000000001', 'Learning', 'Read 10 pages', '{}', '2026-11-01', '2026-11-03');
insert into migration.old_checkins (id, goal_id, user_id, date, completed, updated_at) values
  ('b9100000-0000-4000-8000-0000000000d1', 'b9100000-0000-4000-8000-0000000000c1', 'b9100000-0000-4000-8000-000000000001', '2026-11-01', true, '2026-11-01 18:00+00'),
  ('b9100000-0000-4000-8000-0000000000d2', 'b9100000-0000-4000-8000-0000000000c1', 'b9100000-0000-4000-8000-000000000001', '2026-11-02', true, '2026-11-02 18:00+00');
-- Her old coins (the two perfect days), her old belt, and what she still owed.
insert into migration.old_coin_transactions (id, user_id, amount, reason, ref_date) values
  ('b9100000-0000-4000-8000-0000000000f1', 'b9100000-0000-4000-8000-000000000001', 3, 'daily_100', '2026-11-01'),
  ('b9100000-0000-4000-8000-0000000000f2', 'b9100000-0000-4000-8000-000000000001', 3, 'daily_100', '2026-11-02');
insert into migration.old_belt_history (id, user_id, to_belt, evaluation_date) values
  ('b9100000-0000-4000-8000-0000000000a1', 'b9100000-0000-4000-8000-000000000001', 'yellow', '2026-10-01');
insert into migration.old_penalties (id, user_id, date, kind, settled_at) values
  ('b9100000-0000-4000-8000-0000000000e1', 'b9100000-0000-4000-8000-000000000001', '2026-11-03', 'own_vn', null),
  ('b9100000-0000-4000-8000-0000000000e2', 'b9100000-0000-4000-8000-000000000001', '2026-11-03', 'donation', null),
  ('b9100000-0000-4000-8000-0000000000e3', 'b9100000-0000-4000-8000-000000000001', '2026-10-30', 'own_vn', '2026-10-31');

-- A day of leave she booked, and a free day for everyone: neither counts as missed.
insert into migration.old_leave_bookings (id, user_id, leave_date, status) values
  ('b9100000-0000-4000-8000-0000000000a5', 'b9100000-0000-4000-8000-000000000001', '2026-11-04', 'booked');
insert into migration.old_free_days (day, reason) values ('2026-11-06', 'Old app free day');

select migration.run('mgh-zainab@example.test');
select results_eq($$ select (j ->> 'days_closed')::int, (j ->> 'coins')::int, (j ->> 'belts_written')::int, (j ->> 'obligations')::int
                      from (select migration.run_history('mgh-zainab@example.test') j) x $$,
  $$ values (9, 2, 1, 2) $$, 'nine days closed (1 to 9 November), two old coin rows, her old Yellow belt (White she has already), two open obligations');

select results_eq($$ select day, status::text from public.day_results where user_id = 'a9100000-0000-4000-8000-0000000000e1' and day <= '2026-11-03' order by day $$,
  $$ values ('2026-11-01'::date, 'perfect'), ('2026-11-02'::date, 'perfect'), ('2026-11-03'::date, 'missed') $$,
  'v2''s engine makes the history: perfect, perfect, missed');
select results_eq($$ select day, status::text from public.day_results where user_id = 'a9100000-0000-4000-8000-0000000000e1'
                      and day in ('2026-11-04', '2026-11-06') order by day $$,
  $$ values ('2026-11-04'::date, 'leave'), ('2026-11-06'::date, 'free') $$,
  'her leave day and the free day are closed as leave and free, as in the old app');
select is((select count(*)::int from public.leave_days where user_id = 'a9100000-0000-4000-8000-0000000000e1' and status = 'booked'), 1,
  'her booked leave moves once');
select is((select coins from public.member_stats where user_id = 'a9100000-0000-4000-8000-0000000000e1'), 6,
  'coins are the old app''s 6, not paid again for the perfect days');
select is((select coalesce(sum(amount), 0)::int from public.coin_ledger where user_id = 'a9100000-0000-4000-8000-0000000000e1' and key like 'day:%'), 0,
  'the day coins net to nothing');
select is((select coalesce(xp, 0) from public.member_stats where user_id = 'a9100000-0000-4000-8000-0000000000e1'), 0,
  'Dec-45 (revised): no XP from her history, she starts v2 at 0');
select results_eq($$ select kind::text, status::text, due_at from public.miss_items
                      where member_id = 'a9100000-0000-4000-8000-0000000000e1' and status <> 'void' order by kind $$,
  $$ values ('donation', 'open', '2026-11-06 22:00+00'::timestamptz), ('reflection_note', 'open', '2026-11-04 08:00+00'::timestamptz) $$,
  'what she still owed is open again, due as in the old app; the settled one isn''t');
select is((select count(*)::int from public.miss_items where member_id = 'a9100000-0000-4000-8000-0000000000e1' and day <> '2026-11-03' and status <> 'void'), 0,
  'closing history raised no new obligations');

-- Twice: the same result.
create temp table before as
select (select count(*) from public.day_results where user_id = 'a9100000-0000-4000-8000-0000000000e1')::int r,
       (select count(*) from public.coin_ledger where user_id = 'a9100000-0000-4000-8000-0000000000e1')::int c,
       (select count(*) from public.xp_ledger where user_id = 'a9100000-0000-4000-8000-0000000000e1')::int x,
       (select count(*) from public.miss_items where member_id = 'a9100000-0000-4000-8000-0000000000e1')::int i;
select results_eq($$ select (j ->> 'days_closed')::int, (j ->> 'coins')::int, (j ->> 'belts_written')::int, (j ->> 'obligations')::int
                      from (select migration.run_history('mgh-zainab@example.test') j) x $$,
  $$ values (0, 0, 0, 0) $$, 'a second run does nothing new');
select results_eq(
  $$ select (select count(*) from public.day_results where user_id = 'a9100000-0000-4000-8000-0000000000e1')::int,
            (select count(*) from public.coin_ledger where user_id = 'a9100000-0000-4000-8000-0000000000e1')::int,
            (select count(*) from public.xp_ledger where user_id = 'a9100000-0000-4000-8000-0000000000e1')::int,
            (select count(*) from public.miss_items where member_id = 'a9100000-0000-4000-8000-0000000000e1')::int $$,
  $$ select r, c, x, i from before $$, 'and every count is the same');
select is((select coins from public.member_stats where user_id = 'a9100000-0000-4000-8000-0000000000e1'), 6, 'coins still 6');

select * from finish();
rollback;
