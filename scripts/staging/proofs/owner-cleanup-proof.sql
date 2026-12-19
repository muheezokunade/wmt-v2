-- OWNER-CLEANUP proof (#27, 19 Dec): scripts/migration/owner-cleanup.sql on a synthetic owner in Muheez's
-- state after his move, then checks. Synthetic data only, all in one transaction that rolls back.
-- Run from the repo root, on a local database or staging (never production):
--   psql "$DB_URL" -v ON_ERROR_STOP=0 -f scripts/staging/proofs/owner-cleanup-proof.sql
-- Each check prints t (passed) or f.
begin;
select set_config('wmt.test_now', '2026-12-15 12:00+00', true) is not null as clock_set;
create function pg_temp.wmt() returns uuid language sql as $$ select id from public.spaces where slug = 'wmt' $$;

-- O: WMT's owner (on staging, the real owner role is handed to O inside this transaction), using v2 since 15 Dec.
insert into auth.users (id, email) values ('0c1ea000-0000-4000-8000-0000000000a1', 'owner-cleanup-proof@example.test');
update public.memberships set role = 'admin' where space_id = pg_temp.wmt() and role = 'owner';
insert into public.memberships (space_id, user_id, role)
values (pg_temp.wmt(), '0c1ea000-0000-4000-8000-0000000000a1', 'owner')
on conflict (user_id, space_id) do update set role = 'owner', status = 'active';
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit, position)
values ('0c1ea000-0000-4000-8000-0000000000e1', pg_temp.wmt(), '0c1ea000-0000-4000-8000-0000000000a1', '2026-12-01', 'health', 'Get fitter', 30, 'actions', 0);
insert into public.tasks (space_id, owner_id, goal_id, title, schedule, anchor, effective_from)
values (pg_temp.wmt(), '0c1ea000-0000-4000-8000-0000000000a1', '0c1ea000-0000-4000-8000-0000000000e1', 'Walk 6,000 steps', 'daily', 'any_time', '2026-12-15');
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select pg_temp.wmt(), t.id, t.owner_id, '2026-12-15', true, '2026-12-15 12:00+00', gen_random_uuid()
  from private.tasks_on(pg_temp.wmt(), '0c1ea000-0000-4000-8000-0000000000a1', '2026-12-15') t;
-- His test days: 15 Dec perfect, 16-18 Dec missed (closed by v2), one voice note sent on WhatsApp, and
-- "Yesterday was missed".
select set_config('wmt.test_now', '2026-12-19 06:00+00', true) is not null as clock_set;
select count(*) as days_closed from (select private.close_member_day(pg_temp.wmt(), '0c1ea000-0000-4000-8000-0000000000a1', d::date)
  from generate_series('2026-12-15'::date, '2026-12-18', '1 day') d) x;
update public.miss_items set status = 'submitted', submitted_at = '2026-12-17 08:00+00', submitted_via = 'whatsapp'
 where member_id = '0c1ea000-0000-4000-8000-0000000000a1' and day = '2026-12-16' and kind = 'reflection_note';
select private.queue_notification(pg_temp.wmt(), '0c1ea000-0000-4000-8000-0000000000a1', 'system', 'Yesterday was missed',
  'You owe a 5-minute voice note by 9am.', '/today', 'missed-morning:2026-12-17', false, 'missed_day') is not null as queued;

-- The old app (synthetic): a December reading goal, ticked 10 and 15-18 Dec; a December prayer action
-- (now the built-in five); 30 coins; no streak running.
insert into migration.old_users (id, email, is_active) values ('0c1ea000-0000-4000-8000-0000000000a2', 'owner-cleanup-proof@example.test', true);
insert into migration.old_user_profiles (user_id, display_name, gender) values ('0c1ea000-0000-4000-8000-0000000000a2', 'Synthetic owner', 'male');
insert into migration.old_goals (id, user_id, pillar, text, schedule, start_date, end_date) values
  ('0c1ea000-0000-4000-8000-0000000000a3', '0c1ea000-0000-4000-8000-0000000000a2', 'Learning', 'Read 10 pages', '{}', '2026-12-01', '2026-12-31'),
  ('0c1ea000-0000-4000-8000-0000000000a5', '0c1ea000-0000-4000-8000-0000000000a2', 'Faith', 'Pray Fajr on time', '{}', '2026-12-01', '2026-12-31');
insert into migration.old_checkins (id, goal_id, user_id, date, completed, updated_at)
select ('0c1ea000-0000-4000-8000-0000000001' || to_char(d, 'DD'))::uuid, '0c1ea000-0000-4000-8000-0000000000a3',
       '0c1ea000-0000-4000-8000-0000000000a2', d::date, true, d + time '18:00'
  from unnest(array['2026-12-10', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']::date[]) d;
insert into migration.old_checkins (id, goal_id, user_id, date, completed, updated_at) values
  ('0c1ea000-0000-4000-8000-000000000201', '0c1ea000-0000-4000-8000-0000000000a5', '0c1ea000-0000-4000-8000-0000000000a2', '2026-12-16', true, '2026-12-16 05:00+00');
insert into migration.old_coin_transactions (id, user_id, amount, reason, ref_date)
values ('0c1ea000-0000-4000-8000-0000000000d1', '0c1ea000-0000-4000-8000-0000000000a2', 30, 'synthetic old award', '2026-12-10');
insert into migration.old_streaks (user_id, streak_days, as_of) values ('0c1ea000-0000-4000-8000-0000000000a2', 0, '2026-12-18');

-- His Move me, as on 19 Dec: his v2 days win (#586).
insert into public.move_requests (space_id, user_id, status, started_at, attempts)
values (pg_temp.wmt(), '0c1ea000-0000-4000-8000-0000000000a1', 'moving', now(), 1);
select migration.move_one((select id from public.move_requests where user_id = '0c1ea000-0000-4000-8000-0000000000a1'), '2026-12-19') ->> 'status' as moved;

-- ---- The clean-up: first a dry run (it must end with "DRY RUN" and change nothing), then for real.
select set_config('owner_cleanup.user_id', '0c1ea000-0000-4000-8000-0000000000a1', false) is not null as id_set,
       set_config('owner_cleanup.apply', 'no', false) is not null as dry;
create temp table proof_before as select status::text, count(*) n from public.day_results
 where user_id = '0c1ea000-0000-4000-8000-0000000000a1' and day between '2026-12-15' and '2026-12-18' group by status;
savepoint dry_run;
\ir ../../migration/owner-cleanup.sql
rollback to savepoint dry_run;
select (select string_agg(status || ' ' || n, ', ' order by status) from proof_before)
     = (select string_agg(status::text || ' ' || n, ', ' order by status::text) from (select status, count(*) n from public.day_results
         where user_id = '0c1ea000-0000-4000-8000-0000000000a1' and day between '2026-12-15' and '2026-12-18' group by status) x)
  as "check 1: the dry run changed nothing";

select set_config('owner_cleanup.apply', 'yes', false) is not null as apply;
\ir ../../migration/owner-cleanup.sql

select (select string_agg(day || ' ' || status || ' ' || tasks_done || '/' || tasks_total, ', ' order by day) from public.day_results
         where user_id = '0c1ea000-0000-4000-8000-0000000000a1' and day between '2026-12-15' and '2026-12-18')
     = '2026-12-15 perfect 1/1, 2026-12-16 perfect 1/1, 2026-12-17 perfect 1/1, 2026-12-18 perfect 1/1'
  as "check 2: 15-18 Dec closed again from old-app ticks alone";
select not exists (select 1 from public.miss_items where member_id = '0c1ea000-0000-4000-8000-0000000000a1'
                    and day between '2026-12-15' and '2026-12-18' and status <> 'void')
  as "check 3: every item of those days is void, WhatsApp one too";
select not exists (select 1 from public.notifications where user_id = '0c1ea000-0000-4000-8000-0000000000a1'
                    and dedupe_key like 'missed-morning:2026-12-1%')
  as "check 4: the Yesterday was missed notification is gone";
select (select string_agg(distinct effective_from::text, ',') from public.tasks t where t.owner_id = '0c1ea000-0000-4000-8000-0000000000a1'
         and not exists (select 1 from migration.id_map im where im.old_table = 'tasks' and im.new_id = t.id)) = '2026-12-19'
  as "check 5: his own action and prayers now start on 19 Dec";
select (select string_agg(t.effective_from || '..' || t.effective_to, ',') from public.tasks t
          join migration.id_map im on im.old_table = 'tasks' and im.new_id = t.id
         where t.owner_id = '0c1ea000-0000-4000-8000-0000000000a1') = '2026-12-01..2026-12-18'
  as "check 6: his old-app action covers 15-18 Dec, not 19 Dec";
select (select coalesce(sum(amount), 0) from public.xp_ledger where user_id = '0c1ea000-0000-4000-8000-0000000000a1'
         and day between '2026-12-15' and '2026-12-18') = 0
   and (select coalesce(sum(amount), 0) from public.coin_ledger where user_id = '0c1ea000-0000-4000-8000-0000000000a1'
         and key not like 'legacy:%' and day between '2026-12-15' and '2026-12-18') = 0
  as "check 7: no v2 XP or coins left on those days";
select (select coins from public.member_stats where user_id = '0c1ea000-0000-4000-8000-0000000000a1' and space_id = pg_temp.wmt()) = 30
  as "check 8: his balance is his 30 old-app coins";
select not exists (select 1 from migration.issues i where i.kind = 'checkin_not_moved'
                    and i.old_id like '0c1ea000-0000-4000-8000-0000000001%')
   and (select detail ->> 'reason' from migration.issues where kind = 'checkin_not_moved'
         and old_id = '0c1ea000-0000-4000-8000-000000000201') = 'prayer_builtin'
  as "check 9: placed check-ins have no gap row; prayer one stays";
select not exists (select 1 from migration.compare_totals(array['0c1ea000-0000-4000-8000-0000000000a2'::uuid]) t where t.gated and not t.ok)
  as "check 10: MG-02 matches for him";
select (select role::text from public.memberships where user_id = '0c1ea000-0000-4000-8000-0000000000a1' and space_id = pg_temp.wmt()) = 'owner'
   and exists (select 1 from public.audit_log where action = 'migration.owner_cleanup' and target_id = '0c1ea000-0000-4000-8000-0000000000a1')
  as "check 11: still the owner, and the clean-up is in the audit log";
select (select count(*) from public.audit_log where action = 'day.corrected' and target_id = '0c1ea000-0000-4000-8000-0000000000a1') >= 3
  as "check 12: each changed day has its day.corrected audit row";
rollback;
