-- GOAL-REF proof (#27, 19 Dec): a synthetic member moved from the old app with four December actions, then
-- scripts/migration/goal-ref.sql (dry run, then for real, then again), then checks. Synthetic data only, all in
-- one transaction that rolls back. Run from the repo root, on a local database or staging (never production):
--   psql "$DB_URL" -v ON_ERROR_STOP=0 -f scripts/staging/proofs/goal-ref-proof.sql
-- Each check prints t (passed) or f.
begin;
select set_config('wmt.test_now', '2026-12-19 12:00+00', true) is not null as clock_set;
create function pg_temp.wmt() returns uuid language sql as $$ select id from public.spaces where slug = 'wmt' $$;

-- P: a v2 account (a member of WMT) and the same person in the old app.
insert into auth.users (id, email) values ('0a7e0000-0000-4000-8000-0000000000a1', 'goal-ref-proof@example.test');
insert into public.memberships (space_id, user_id, role) values (pg_temp.wmt(), '0a7e0000-0000-4000-8000-0000000000a1', 'member')
on conflict (user_id, space_id) do update set role = 'member', status = 'active';
insert into migration.old_users (id, email, is_active) values ('0a7e0000-0000-4000-8000-0000000000a2', 'goal-ref-proof@example.test', true);
insert into migration.old_user_profiles (user_id, display_name, gender) values ('0a7e0000-0000-4000-8000-0000000000a2', 'Synthetic member', 'female');
-- Four December actions:
--   b1, b2: two actions sharing one goal (written two ways), each with a daily target;
--   c1: neither a goal nor a target;
--   e1: a goal over 120 characters and a target over 60.
insert into migration.old_goals (id, user_id, pillar, text, schedule, start_date, end_date, goal_ref, daily_target) values
  ('0a7e0000-0000-4000-8000-0000000000b1', '0a7e0000-0000-4000-8000-0000000000a2', 'Faith', 'Read one page of the Quran', '{}', '2026-12-01', '2026-12-31',
   'Consistent Quran', '1 page'),
  ('0a7e0000-0000-4000-8000-0000000000b2', '0a7e0000-0000-4000-8000-0000000000a2', 'Faith', 'Listen to a tafsir lesson', '{}', '2026-12-01', '2026-12-31',
   '  consistent   QURAN ', '10-15 mins'),
  ('0a7e0000-0000-4000-8000-0000000000c1', '0a7e0000-0000-4000-8000-0000000000a2', 'Health', 'Walk after work', '{}', '2026-12-01', '2026-12-31', null, null),
  ('0a7e0000-0000-4000-8000-0000000000e1', '0a7e0000-0000-4000-8000-0000000000a2', 'Learning', 'Read a chapter', '{1,3,5}', '2026-12-01', '2026-12-31',
   repeat('A very long goal ', 8), repeat('about twenty pages ', 4));
insert into migration.old_checkins (id, goal_id, user_id, date, completed, updated_at)
select ('0a7e0000-0000-4000-8000-0000000001' || to_char(d, 'DD'))::uuid, '0a7e0000-0000-4000-8000-0000000000b1',
       '0a7e0000-0000-4000-8000-0000000000a2', d::date, true, d + time '18:00'
  from generate_series('2026-12-10'::date, '2026-12-18', '1 day') d;
insert into migration.old_coin_transactions (id, user_id, amount, reason, ref_date)
values ('0a7e0000-0000-4000-8000-0000000000d1', '0a7e0000-0000-4000-8000-0000000000a2', 12, 'synthetic old award', '2026-12-10');
insert into migration.old_streaks (user_id, streak_days, as_of) values ('0a7e0000-0000-4000-8000-0000000000a2', 0, '2026-12-18');

-- Her Move me, as the move makes it: four actions, each under its area's goal.
insert into public.move_requests (space_id, user_id, status, started_at, attempts)
values (pg_temp.wmt(), '0a7e0000-0000-4000-8000-0000000000a1', 'moving', now(), 1);
select migration.move_one((select id from public.move_requests where user_id = '0a7e0000-0000-4000-8000-0000000000a1'), '2026-12-19') ->> 'status' as moved;

create function pg_temp.task(p_old text) returns public.tasks language sql as $$
  select t.* from public.tasks t join migration.id_map m on m.new_id = t.id
   where m.old_table = 'tasks' and m.old_id = p_old || ':2026-12-01' $$;
create function pg_temp.goal_of(p_old text) returns public.goals language sql as $$
  select g.* from public.goals g where g.id = (pg_temp.task(p_old)).goal_id $$;
create temp table proof_before as
select (select count(*) from public.task_days where owner_id = '0a7e0000-0000-4000-8000-0000000000a1') as ticks,
       (select string_agg(day || ':' || status, ',' order by day) from public.day_results where user_id = '0a7e0000-0000-4000-8000-0000000000a1') as days,
       (select coalesce(sum(amount), 0) from public.coin_ledger where user_id = '0a7e0000-0000-4000-8000-0000000000a1') as coins,
       (select coalesce(sum(amount), 0) from public.xp_ledger where user_id = '0a7e0000-0000-4000-8000-0000000000a1') as xp,
       (pg_temp.goal_of('0a7e0000-0000-4000-8000-0000000000b1')).id as faith_goal,
       (pg_temp.goal_of('0a7e0000-0000-4000-8000-0000000000c1')).id as health_goal,
       (pg_temp.goal_of('0a7e0000-0000-4000-8000-0000000000e1')).id as learning_goal;
select (select faith_goal from proof_before) = (pg_temp.goal_of('0a7e0000-0000-4000-8000-0000000000b2')).id
  as "check 0: before, both Faith actions share the area goal";

-- ---- Dry run: it must end with "DRY RUN" and change nothing.
select set_config('goal_ref.apply', 'no', false) is not null as dry;
savepoint dry_run;
\ir ../../migration/goal-ref.sql
rollback to savepoint dry_run;
select (pg_temp.task('0a7e0000-0000-4000-8000-0000000000b1')).target is null
   and (pg_temp.goal_of('0a7e0000-0000-4000-8000-0000000000b1')).id = (select faith_goal from proof_before)
  as "check 1: the dry run changed nothing";

-- ---- For real.
select set_config('goal_ref.apply', 'yes', false) is not null as apply;
\ir ../../migration/goal-ref.sql

select (pg_temp.task('0a7e0000-0000-4000-8000-0000000000b1')).target = '1 page'
   and (pg_temp.task('0a7e0000-0000-4000-8000-0000000000b2')).target = '10-15 mins'
  as "check 2: each action has its old daily target";
select (pg_temp.task('0a7e0000-0000-4000-8000-0000000000c1')).target is null
  as "check 3: an action with no daily target has none";
select char_length((pg_temp.task('0a7e0000-0000-4000-8000-0000000000e1')).target) = 60
  as "check 4: a daily target over 60 characters is cut to 60";
select (pg_temp.goal_of('0a7e0000-0000-4000-8000-0000000000b1')).id = (pg_temp.goal_of('0a7e0000-0000-4000-8000-0000000000b2')).id
   and (pg_temp.goal_of('0a7e0000-0000-4000-8000-0000000000b1')).title = 'Consistent Quran'
   and (pg_temp.goal_of('0a7e0000-0000-4000-8000-0000000000b1')).pillar = 'faith'
  as "check 5: two actions sharing a goal sit under one, named for it";
select (pg_temp.goal_of('0a7e0000-0000-4000-8000-0000000000b1')).target_value = 62
  as "check 6: its target is its actions' December days (31 + 31)";
select (pg_temp.goal_of('0a7e0000-0000-4000-8000-0000000000c1')).id = (select health_goal from proof_before)
  as "check 7: an action with no goal stays under the area goal";
select (pg_temp.goal_of('0a7e0000-0000-4000-8000-0000000000e1')).id = (select learning_goal from proof_before)
  as "check 8: a goal over 120 characters stays under the area goal";
select not exists (select 1 from public.goals where id = (select faith_goal from proof_before))
   and not exists (select 1 from migration.id_map where old_table = 'goals' and new_id = (select faith_goal from proof_before))
  as "check 9: the emptied Faith area goal and its id_map row go";
select (select ticks from proof_before) = (select count(*) from public.task_days where owner_id = '0a7e0000-0000-4000-8000-0000000000a1')
   and (select days from proof_before) is not distinct from
       (select string_agg(day || ':' || status, ',' order by day) from public.day_results where user_id = '0a7e0000-0000-4000-8000-0000000000a1')
   and (select coins from proof_before) = (select coalesce(sum(amount), 0) from public.coin_ledger where user_id = '0a7e0000-0000-4000-8000-0000000000a1')
   and (select xp from proof_before) = (select coalesce(sum(amount), 0) from public.xp_ledger where user_id = '0a7e0000-0000-4000-8000-0000000000a1')
  as "check 10: ticks, closed days, coins and XP unchanged";
select (select bool_and(ok) from migration.compare_totals(array['0a7e0000-0000-4000-8000-0000000000a2'::uuid]) where gated)
  as "check 11: MG-02 matches for her";

-- ---- Again: nothing more to do.
create temp table proof_mid as select count(*) as goals from public.goals where owner_id = '0a7e0000-0000-4000-8000-0000000000a1';
\ir ../../migration/goal-ref.sql
select (select goals from proof_mid) = (select count(*) from public.goals where owner_id = '0a7e0000-0000-4000-8000-0000000000a1')
   and (pg_temp.goal_of('0a7e0000-0000-4000-8000-0000000000b1')).title = 'Consistent Quran'
   and exists (select 1 from public.audit_log where action = 'migration.goal_ref' and details ->> 'apply' = 'true'
                 and (details ->> 'targets_set')::int = 0 and (details ->> 'goals_made')::int = 0
                 and (details ->> 'empty_area_goals_removed')::int = 0)
  as "check 12: a second run changes nothing";

rollback;
