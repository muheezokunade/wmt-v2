-- MOVE-OWNER (#27, 19 Dec): "Move me" for an account that already uses v2. Muheez's own account (the WMT
-- owner) was kept on the old app with "check-ins unexplained = 1": the move never recorded the
-- check-ins it leaves behind, and it would have closed his own v2 days again with old ticks.
-- Now days already in v2 win: from his first own v2 day the old app adds no ticks and changes no
-- closed day; before it, the old app fills in. A fresh account moves exactly as before.
-- Synthetic old-app data only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(18);

create function pg_temp.wmt() returns uuid language sql as $$ select id from public.spaces where slug = 'wmt' $$;
-- O: the owner, using v2 since 15 Dec. F: a fresh account (created for the move, never used).
insert into auth.users (id, email) values
  ('70e00000-0000-4000-8000-0000000000a1', 'move-owner-o@example.test'),
  ('70e00000-0000-4000-8000-0000000000b1', 'move-owner-f@example.test');
-- WMT has one owner (memberships_one_owner); on a copy of staging that's someone else, so O takes it here.
update public.memberships set role = 'admin' where space_id = pg_temp.wmt() and role = 'owner';
insert into public.memberships (space_id, user_id, role)
values (pg_temp.wmt(), '70e00000-0000-4000-8000-0000000000a1', 'owner'), (pg_temp.wmt(), '70e00000-0000-4000-8000-0000000000b1', 'member')
on conflict (user_id, space_id) do update set role = excluded.role, status = 'active';

-- O's own v2 life: one action from 15 Dec, ticked on 15 Dec, nothing on 16-18 Dec. Each day closed by v2.
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit, position)
values ('70e00000-0000-4000-8000-0000000000e1', pg_temp.wmt(), '70e00000-0000-4000-8000-0000000000a1', '2026-12-01', 'health', 'Get fitter', 30, 'actions', 0);
insert into public.tasks (space_id, owner_id, goal_id, title, schedule, anchor, effective_from)
values (pg_temp.wmt(), '70e00000-0000-4000-8000-0000000000a1', '70e00000-0000-4000-8000-0000000000e1', 'Walk 6,000 steps', 'daily', 'any_time', '2026-12-15');
select set_config('wmt.test_now', '2026-12-15 12:00+00', true) is null;
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select pg_temp.wmt(), t.id, t.owner_id, '2026-12-15', true, '2026-12-15 12:00+00', gen_random_uuid()
  from private.tasks_on(pg_temp.wmt(), '70e00000-0000-4000-8000-0000000000a1', '2026-12-15') t;
select set_config('wmt.test_now', '2026-12-19 03:00+00', true) is null;
select private.close_member_day(pg_temp.wmt(), '70e00000-0000-4000-8000-0000000000a1', d::date)
  from generate_series('2026-12-15'::date, '2026-12-18', '1 day') d;
create temp table mo_before as
select (select string_agg(day || ' ' || status || ' ' || tasks_done || '/' || tasks_total, ', ' order by day) from public.day_results
         where user_id = '70e00000-0000-4000-8000-0000000000a1' and space_id = pg_temp.wmt()) as days,
       (select count(*) from public.miss_items where member_id = '70e00000-0000-4000-8000-0000000000a1' and status = 'open') as open_items,
       (select coalesce(sum(amount), 0) from public.coin_ledger where user_id = '70e00000-0000-4000-8000-0000000000a1') as coins;

-- The old app (synthetic). O: a December reading goal with ticks on 10 Dec (before his v2 days) and
-- 16 Dec (one of them), a December prayer action (now the built-in five), a tick dated ahead
-- (20 Dec) and 30 coins. F: the same reading goal, ticked on 10 and 16 Dec.
insert into migration.old_users (id, email, is_active) values
  ('70e00000-0000-4000-8000-0000000000a2', 'move-owner-o@example.test', true),
  ('70e00000-0000-4000-8000-0000000000b2', 'move-owner-f@example.test', true);
insert into migration.old_user_profiles (user_id, display_name, gender) values
  ('70e00000-0000-4000-8000-0000000000a2', 'Synthetic O', 'male'), ('70e00000-0000-4000-8000-0000000000b2', 'Synthetic F', 'female');
insert into migration.old_goals (id, user_id, pillar, text, schedule, start_date, end_date) values
  ('70e00000-0000-4000-8000-0000000000a3', '70e00000-0000-4000-8000-0000000000a2', 'Learning', 'Read 10 pages', '{}', '2026-12-01', '2026-12-31'),
  ('70e00000-0000-4000-8000-0000000000a5', '70e00000-0000-4000-8000-0000000000a2', 'Faith', 'Pray Fajr on time', '{}', '2026-12-01', '2026-12-31'),
  ('70e00000-0000-4000-8000-0000000000b3', '70e00000-0000-4000-8000-0000000000b2', 'Learning', 'Read 10 pages', '{}', '2026-12-01', '2026-12-31');
insert into migration.old_checkins (id, goal_id, user_id, date, completed, updated_at) values
  ('70e00000-0000-4000-8000-0000000000c1', '70e00000-0000-4000-8000-0000000000a3', '70e00000-0000-4000-8000-0000000000a2', '2026-12-10', true, '2026-12-10 18:00+00'),
  ('70e00000-0000-4000-8000-0000000000c2', '70e00000-0000-4000-8000-0000000000a3', '70e00000-0000-4000-8000-0000000000a2', '2026-12-16', true, '2026-12-16 18:00+00'),
  ('70e00000-0000-4000-8000-0000000000c3', '70e00000-0000-4000-8000-0000000000a5', '70e00000-0000-4000-8000-0000000000a2', '2026-12-12', true, '2026-12-12 05:00+00'),
  ('70e00000-0000-4000-8000-0000000000c4', '70e00000-0000-4000-8000-0000000000a3', '70e00000-0000-4000-8000-0000000000a2', '2026-12-20', true, '2026-12-18 18:00+00'),
  ('70e00000-0000-4000-8000-0000000000c5', '70e00000-0000-4000-8000-0000000000b3', '70e00000-0000-4000-8000-0000000000b2', '2026-12-10', true, '2026-12-10 18:00+00'),
  ('70e00000-0000-4000-8000-0000000000c6', '70e00000-0000-4000-8000-0000000000b3', '70e00000-0000-4000-8000-0000000000b2', '2026-12-16', true, '2026-12-16 18:00+00');
insert into migration.old_coin_transactions (id, user_id, amount, reason, ref_date) values
  ('70e00000-0000-4000-8000-0000000000d1', '70e00000-0000-4000-8000-0000000000a2', 30, 'synthetic old award', '2026-12-10');
insert into migration.old_streaks (user_id, streak_days, as_of) values
  ('70e00000-0000-4000-8000-0000000000a2', 0, '2026-12-18'), ('70e00000-0000-4000-8000-0000000000b2', 0, '2026-12-18');

create function pg_temp.reason(p_checkin text) returns text language sql as $$
  select detail ->> 'reason' from migration.issues
   where kind = 'checkin_not_moved' and old_table = 'checkins' and old_id = '70e00000-0000-4000-8000-0000000000' || p_checkin $$;
create function pg_temp.moved(p_checkin text) returns boolean language sql as $$
  select exists (select 1 from public.task_days
                  where mutation_id = migration.stable_uuid('checkin:70e00000-0000-4000-8000-0000000000' || p_checkin)) $$;

-- Both asked to move and the mover has claimed them (set directly, so a copy of staging's own queue
-- can't take the claim; MG-04's test covers the tap and the claim).
insert into public.move_requests (space_id, user_id, status, started_at, attempts) values
  (pg_temp.wmt(), '70e00000-0000-4000-8000-0000000000a1', 'moving', now(), 1),
  (pg_temp.wmt(), '70e00000-0000-4000-8000-0000000000b1', 'moving', now(), 1);
create function pg_temp.req(p_user text) returns uuid language sql as $$
  select id from public.move_requests where user_id = p_user::uuid order by requested_at desc limit 1 $$;

select is(migration.v2_from('70e00000-0000-4000-8000-0000000000a1'), '2026-12-15'::date,
  'MOVE-OWNER: the owner''s first own v2 day is 15 Dec (his own action and tick)');
select is(migration.v2_from('70e00000-0000-4000-8000-0000000000b1'), null::date,
  'MOVE-OWNER: a fresh account has no own v2 day');

-- ---- The owner's move
select is(migration.move_one(pg_temp.req('70e00000-0000-4000-8000-0000000000a1'), '2026-12-19') ->> 'status', 'moved',
  'MOVE-OWNER: the owner, who already uses v2, is moved (not kept on the old app)');
select is((select array_to_string(failed_checks, ',') from public.move_requests where id = pg_temp.req('70e00000-0000-4000-8000-0000000000a1')), '',
  'MOVE-OWNER: no check failed');
select ok(pg_temp.moved('c1'), 'MOVE-OWNER: his old tick from before his v2 days (10 Dec) is moved');
select is(pg_temp.moved('c2')::text || ' ' || coalesce(pg_temp.reason('c2'), 'none'), 'false lived_in_v2',
  'MOVE-OWNER: his old tick on one of his own v2 days (16 Dec) is not moved, with the reason lived_in_v2');
select is(pg_temp.reason('c3') || ', ' || pg_temp.reason('c4'), 'prayer_builtin, future',
  'MOVE-OWNER: a December prayer tick and a tick dated ahead are recorded with their reasons, not unexplained');
select is((select string_agg(day || ' ' || status || ' ' || tasks_done || '/' || tasks_total, ', ' order by day) from public.day_results
            where user_id = '70e00000-0000-4000-8000-0000000000a1' and space_id = pg_temp.wmt() and day >= '2026-12-15'),
          (select days from mo_before),
  'MOVE-OWNER: his own v2 days (15-18 Dec) keep their results');
select is((select count(*) from public.miss_items where member_id = '70e00000-0000-4000-8000-0000000000a1' and status = 'open'
            and day >= '2026-12-15'), (select open_items from mo_before),
  'MOVE-OWNER: his missed-day items from his v2 days are still owed (none voided)');
select is((select coalesce(sum(amount), 0) from public.coin_ledger where user_id = '70e00000-0000-4000-8000-0000000000a1'
            and key not like 'legacy:%' and day >= '2026-12-15'), (select coins from mo_before),
  'MOVE-OWNER: the coins he earned on his v2 days are kept');
select is((select coins from public.member_stats where user_id = '70e00000-0000-4000-8000-0000000000a1' and space_id = pg_temp.wmt()),
          30 + (select coins from mo_before)::int,
  'MOVE-OWNER: his balance is his 30 old coins plus his v2 coins');
select is((select string_agg(t.effective_from || '..' || coalesce(t.effective_to::text, 'open'), ', ') from public.tasks t
             join migration.id_map im on im.old_table = 'tasks' and im.new_id = t.id
            where t.owner_id = '70e00000-0000-4000-8000-0000000000a1'), '2026-12-01..2026-12-14',
  'MOVE-OWNER: his moved reading action ends the day before his v2 days (so it isn''t next to his own on Today)');
select is((select count(*)::int from public.tasks where owner_id = '70e00000-0000-4000-8000-0000000000a1' and title = 'Walk 6,000 steps'
            and effective_from = '2026-12-15' and effective_to is null), 1,
  'MOVE-OWNER: his own v2 action is untouched');
select is((select role::text from public.memberships where user_id = '70e00000-0000-4000-8000-0000000000a1' and space_id = pg_temp.wmt()), 'owner',
  'MOVE-OWNER: he is still the owner');
select is((select count(*)::int from migration.compare_totals(array['70e00000-0000-4000-8000-0000000000a2'::uuid]) t where t.gated and not t.ok), 0,
  'MOVE-OWNER: MG-02''s totals check for him matches after the move (re-run as move-me.sql does)');

-- ---- A fresh account moves exactly as before
select is(migration.move_one(pg_temp.req('70e00000-0000-4000-8000-0000000000b1'), '2026-12-19') ->> 'status', 'moved',
  'MOVE-OWNER: a fresh account is moved');
select ok(pg_temp.moved('c5') and pg_temp.moved('c6'),
  'MOVE-OWNER: a fresh account''s old ticks all move, 16 Dec included (no own v2 days to keep)');

-- ---- The family move's report still covers everyone moved
-- (At least 1: on a copy of staging, members moved in rehearsals are reported too.)
select ok(coalesce((migration.report_checkin_gaps('2026-12-19') ->> 'lived_in_v2')::int, 0) >= 1 and pg_temp.reason('c2') = 'lived_in_v2',
  'MOVE-OWNER: report_checkin_gaps (the family move) still reports for everyone moved, with the new reason');

select * from finish();
rollback;
