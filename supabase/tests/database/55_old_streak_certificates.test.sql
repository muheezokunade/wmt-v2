-- Dec-50: old-app streaks of 30, 100 or 365 days earn those certificates in v2, dated the day they were
-- reached and marked as from the old app, with no XP. v2's streak rule: met/perfect count, missed resets,
-- leave and the like hold. Only days before the cutover count.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(7);

insert into auth.users (id, email) values
  ('a5500000-0000-4000-8000-0000000000e1', 'streak-amina@example.test'),
  ('a5500000-0000-4000-8000-0000000000e2', 'streak-yusuf@example.test');
insert into migration.old_users (id, email, is_active, is_admin, created_at) values
  ('b5500000-0000-4000-8000-000000000001', 'streak-amina@example.test', true, false, '2025-12-01'),
  ('b5500000-0000-4000-8000-000000000002', 'streak-yusuf@example.test', true, false, '2025-12-01');
insert into migration.id_map (old_table, old_id, new_id) values
  ('users', 'b5500000-0000-4000-8000-000000000001', 'a5500000-0000-4000-8000-0000000000e1'),
  ('users', 'b5500000-0000-4000-8000-000000000002', 'a5500000-0000-4000-8000-0000000000e2');
insert into public.memberships (space_id, user_id)
  select s.id, u.id from public.spaces s cross join (values ('a5500000-0000-4000-8000-0000000000e1'::uuid), ('a5500000-0000-4000-8000-0000000000e2'::uuid)) u(id)
   where s.slug = 'wmt';

create function pg_temp.days(p_user text, p_from date, p_to date, p_status text) returns void language sql as $$
  insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct)
  select (select id from public.spaces where slug = 'wmt'), p_user::uuid, d::date, p_status::public.day_status,
         3, case when p_status in ('met', 'perfect') then 3 else 0 end, case when p_status in ('met', 'perfect') then 100 else 0 end
    from generate_series(p_from, p_to, interval '1 day') d
$$;
-- Amina: 1-31 January on track, except a leave day on the 15th (it holds the run), so day 30 is the 31st.
select pg_temp.days('a5500000-0000-4000-8000-0000000000e1', '2026-01-01', '2026-01-14', 'met');
select pg_temp.days('a5500000-0000-4000-8000-0000000000e1', '2026-01-15', '2026-01-15', 'leave');
select pg_temp.days('a5500000-0000-4000-8000-0000000000e1', '2026-01-16', '2026-01-31', 'perfect');
select pg_temp.days('a5500000-0000-4000-8000-0000000000e1', '2026-02-01', '2026-02-01', 'missed');
select pg_temp.days('a5500000-0000-4000-8000-0000000000e1', '2026-02-02', '2026-03-10', 'met');
-- Yusuf: 29, a missed day, 29 more; then days after the cutover, which aren't old-app days.
select pg_temp.days('a5500000-0000-4000-8000-0000000000e2', '2026-01-01', '2026-01-29', 'met');
select pg_temp.days('a5500000-0000-4000-8000-0000000000e2', '2026-01-30', '2026-01-30', 'missed');
select pg_temp.days('a5500000-0000-4000-8000-0000000000e2', '2026-05-03', '2026-05-31', 'met');
select pg_temp.days('a5500000-0000-4000-8000-0000000000e2', '2026-06-01', '2026-06-05', 'met');

select is(migration.run_old_streaks(null, '2026-06-01'), '{"old_streak_certificates": {"30": 1, "100": 0, "365": 0}}'::jsonb,
  'one 30-day certificate: Amina''s second run of 37 also passes 30, but a certificate is issued once');

select results_eq($$
  select subject, title, detail, (issued_at at time zone 'Africa/Lagos')::date from public.certificates
   where user_id = 'a5500000-0000-4000-8000-0000000000e1' and kind = 'streak'
$$, $$ values ('30', '30 days in a row', 'Reached in WMT before the new app', date '2026-01-31') $$,
  'Amina''s certificate is dated the day she reached 30 (a leave day holds the run) and says it was before the new app');

select is((select count(*)::int from public.certificates where user_id = 'a5500000-0000-4000-8000-0000000000e2'), 0,
  'Yusuf never had 30 in a row before the cutover: a missed day starts again, and days after the cutover don''t count');

select is((select count(*)::int from public.xp_ledger where user_id = 'a5500000-0000-4000-8000-0000000000e1' and reason like 'streak%'), 0,
  'no streak XP (Dec-45)');

select is(migration.run_old_streaks(null, '2026-06-01') -> 'old_streak_certificates' ->> '30', '0', 'running the move again issues nothing twice');
select is((select count(*)::int from public.certificates where user_id = 'a5500000-0000-4000-8000-0000000000e1'), 1, 'and Amina still has one');

select ok(migration.run_history('nobody@example.test', '2026-06-01') ? 'old_streak_certificates',
  'run_history runs the old streaks after closing the old days');

select * from finish();
rollback;
