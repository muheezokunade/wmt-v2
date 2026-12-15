-- F18-06: running a moved member's history again with a later cutover leaves the days she has
-- lived in v2 alone. Synthetic old-app data only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(8);

-- One old-app member with a November goal, one old check-in and 7 old coins.
insert into auth.users (id, email) values ('f1806000-0000-4000-8000-000000000001', 'f18-06@example.test');
insert into migration.old_users (id, email, is_active) values ('f1806000-0000-4000-8000-000000000002', 'f18-06@example.test', true);
insert into migration.old_user_profiles (user_id, display_name, gender) values ('f1806000-0000-4000-8000-000000000002', 'Synthetic F18-06', 'female');
insert into migration.old_goals (id, user_id, pillar, text, schedule, start_date, end_date)
values ('f1806000-0000-4000-8000-000000000003', 'f1806000-0000-4000-8000-000000000002', 'Learning', 'Read 10 pages', '{}', '2026-11-01', '2026-11-30');
insert into migration.old_checkins (id, goal_id, user_id, date, completed, updated_at)
values ('f1806000-0000-4000-8000-000000000004', 'f1806000-0000-4000-8000-000000000003', 'f1806000-0000-4000-8000-000000000002', '2026-11-01', true, '2026-11-01 18:00+00');
insert into migration.old_coin_transactions (id, user_id, amount, reason, ref_date)
values ('f1806000-0000-4000-8000-000000000005', 'f1806000-0000-4000-8000-000000000002', 7, 'synthetic old award', '2026-11-01');

create function pg_temp.wmt() returns uuid language sql as $$ select id from public.spaces where slug = 'wmt' $$;
create function pg_temp.coins() returns integer language sql as $$
  select coins from public.member_stats where user_id = 'f1806000-0000-4000-8000-000000000001' $$;
create function pg_temp.net(p_day text) returns integer language sql as $$
  select coalesce(sum(amount), 0)::int from public.coin_ledger where user_id = 'f1806000-0000-4000-8000-000000000001'
     and (key = 'day:' || p_day or key like 'day:' || p_day || ':c%') $$;
-- She ticks every action on a day, as the app does, before its lock.
create function pg_temp.tick_all(p_day date) returns void language plpgsql as $$
begin
  perform set_config('wmt.test_now', (p_day + time '12:00')::text || '+00', true);
  insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select pg_temp.wmt(), t.id, 'f1806000-0000-4000-8000-000000000001', p_day, true, p_day + time '12:00', gen_random_uuid()
    from private.tasks_on(pg_temp.wmt(), 'f1806000-0000-4000-8000-000000000001', p_day) t;
end $$;

-- The move, on 3 Nov, with cutover 3 Nov (the day the old app stopped for her).
select set_config('wmt.test_now', '2026-11-03 08:00+00', true) is null;
select migration.run('f18-06@example.test') is not null;
update migration.id_map set moved_at = '2026-11-03 08:00+00' where old_table = 'users' and old_id = 'f1806000-0000-4000-8000-000000000002';
select migration.run_history('f18-06@example.test', '2026-11-03') is not null;
select is(pg_temp.coins(), 7, 'F18-06: after the move she has her 7 old coins (history days earn none of their own)');

-- She lives in v2: 3 and 4 Nov perfect (+3 each), 5 Nov missed (a voice note owed).
select pg_temp.tick_all('2026-11-03'); select pg_temp.tick_all('2026-11-04');
select set_config('wmt.test_now', '2026-11-06 08:00+00', true) is null;
select private.close_member_day(pg_temp.wmt(), 'f1806000-0000-4000-8000-000000000001', d::date)
  from generate_series('2026-11-03'::date, '2026-11-05', '1 day') d;
select is(pg_temp.coins(), 13, 'F18-06: two perfect v2 days earn her +6 (13)');

-- A later run reaches her again with a later cutover (as 1 Jan would with moved_before left blank).
create temp table f18_06_rerun as select migration.run_history('f18-06@example.test', '2026-11-07') as r;
select is(pg_temp.coins(), 13, 'F18-06: the later run leaves her v2 coins alone (still 13)');
select is(pg_temp.net('2026-11-03') || '/' || pg_temp.net('2026-11-04'), '3/3', 'F18-06: both v2 days keep their +3');
select is((select status::text from public.miss_items where member_id = 'f1806000-0000-4000-8000-000000000001'
            and day = '2026-11-05' and kind = 'reflection_note'), 'open', 'F18-06: the missed v2 day''s voice note is still owed');
select is((select r->>'v2_days_kept' from f18_06_rerun), '3', 'F18-06: the run reports the three v2 days it left alone');
select is(pg_temp.net('2026-11-01'), 0, 'F18-06: a day before her move is still history (no day coins of its own)');
-- And running it again with the first cutover changes nothing either.
select is((migration.run_history('f18-06@example.test', '2026-11-03'))->>'days_closed', '0', 'F18-06: a resume with the first cutover closes nothing');

select * from finish();
rollback;
