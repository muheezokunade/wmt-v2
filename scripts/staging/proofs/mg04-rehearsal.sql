-- MG-04 rehearsal on STAGING (#27, Reviewer 15 Dec): "Move me" end to end for one fresh qa-proof
-- member, against a synthetic old-app copy of her written into migration.old_* (never the real old
-- app). Everything runs in ONE transaction that is rolled back: the old-app rows, the move_me switch,
-- her tap, the move, the reruns. Before #410 merges, staging has no "Move me" tables, so #410's
-- migration is applied inside the same transaction and rolled back too. Prints counts, statuses and
-- MG-02 check names only (no names, emails or ids).
--   psql "$DB_URL" -X -qAt -v ON_ERROR_STOP=1 -v user_id=<qa-proof member> -f mg04-rehearsal.sql
\set ON_ERROR_STOP on
set client_min_messages = warning;
begin;

select not exists (select 1 from pg_tables where schemaname = 'public' and tablename = 'move_requests') as mg04_needs_schema \gset
\if :mg04_needs_schema
\ir ../../../supabase/migrations/20270221240000_mg04_move_me.sql
select 'SCHEMA|#410''s migration, applied inside this transaction and rolled back';
\endif

-- Only a fresh qa-proof test member, with no old-app copy yet and nothing moved.
create temp table mg04 as
select u.id as user_id, u.email, (select id from public.spaces where slug = 'wmt') as space_id,
       gen_random_uuid() as old_id, gen_random_uuid() as old_goal,
       (now() at time zone 'Africa/Lagos')::date as today
  from auth.users u where u.id = :'user_id'::uuid;
do $$
declare m mg04;
begin
  select * into m from mg04;
  if m.user_id is null or m.email !~ '^qa-proof\+\d+@example\.test$' then raise exception 'Not a qa-proof test member.'; end if;
  if exists (select 1 from migration.old_users o where lower(o.email) = lower(m.email))
     or exists (select 1 from migration.id_map i where i.new_id = m.user_id) then
    raise exception 'This member already has an old-app copy or was moved; use a fresh qa-proof member.';
  end if;
  if not exists (select 1 from public.memberships where space_id = m.space_id and user_id = m.user_id and status = 'active') then
    raise exception 'Not an active WMT member.';
  end if;
  if exists (select 1 from public.move_requests where status in ('queued', 'moving')) then
    raise exception 'Someone else is waiting to move on staging; the rehearsal would claim them. Stopping.';
  end if;
end $$;

-- The synthetic old app: a goal, two check-ins, 30 coins and the streaks row every export loads.
insert into migration.old_users (id, email, is_active) select old_id, email, true from mg04;
insert into migration.old_user_profiles (user_id, display_name, gender) select old_id, 'MG-04 rehearsal', 'female' from mg04;
insert into migration.old_goals (id, user_id, pillar, text, schedule, start_date, end_date)
select old_goal, old_id, 'Learning', 'Read 10 pages', '{}', today - 10, today + 20 from mg04;
insert into migration.old_checkins (id, goal_id, user_id, date, completed, updated_at)
select gen_random_uuid(), old_goal, old_id, d, true, d + time '18:00' from mg04, lateral (values (today - 3), (today - 2)) v(d);
insert into migration.old_coin_transactions (id, user_id, amount, reason, ref_date)
select gen_random_uuid(), old_id, 30, 'MG-04 rehearsal', today - 2 from mg04;
insert into migration.old_streaks (user_id, streak_days, as_of) select old_id, 0, today - 1 from mg04;

-- Her rows in every v2 table that has a user_id: a fingerprint to show reruns change nothing.
create function pg_temp.her_rows() returns text language plpgsql as $$
declare t record; n bigint; acc text := '';
begin
  for t in select c.table_schema, c.table_name from information_schema.columns c
            join information_schema.tables x on x.table_schema = c.table_schema and x.table_name = c.table_name and x.table_type = 'BASE TABLE'
           where c.table_schema = 'public' and c.column_name = 'user_id' and c.table_name not in ('move_requests')
           order by c.table_name loop
    execute format('select count(*) from %I.%I where user_id = $1', t.table_schema, t.table_name) into n using (select user_id from mg04);
    if n > 0 then acc := acc || t.table_name || '=' || n || ' '; end if;
  end loop;
  return md5(acc) || ' (' || btrim(acc) || ')';
end $$;
create function pg_temp.tap() returns text language plpgsql as $$
begin
  return public.request_move((select space_id from mg04)) ->> 'status';
exception when others then return 'refused: ' || sqlerrm;
end $$;
grant select on mg04 to authenticated;
grant execute on all functions in schema pg_temp to authenticated;
create function pg_temp.as_her() returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', (select user_id from mg04), 'role', 'authenticated')::text, true); end $$;

-- Everyone else already moved on staging: their MG-02 totals, to show the move leaves them alone.
create temp table mg04_others as
select coalesce(array_agg(distinct m.old_id::uuid), '{}') as scope from migration.id_map m
 where m.old_table = 'users' and m.old_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'  -- test fixtures use other ids
   and m.old_id <> (select old_id::text from mg04);
select format('OTHERS_BEFORE|members=%s|%s', cardinality(scope),
              (select md5(string_agg(t.check_name || ':' || t.old_app || ':' || t.v2, ',' order by t.check_name))
                 from migration.compare_totals(scope) t where t.gated)) from mg04_others;

-- MG-02 for her before the move: the old app has her; v2 doesn't yet.
select format('BEFORE|%s|old_app=%s|v2=%s|ok=%s', t.check_name, t.old_app, t.v2, t.ok)
  from migration.compare_totals((select array[old_id] from mg04)) t where t.gated order by t.check_name;

-- The tap while move_me is off, then with it on (on only inside this transaction).
select pg_temp.as_her() as _ \gset
set local role authenticated;
select format('TAP_OFF|%s', pg_temp.tap());
reset role;
update public.platform_flags set enabled = true, reason = 'MG-04 staging rehearsal (rolled back)' where key = 'move_me';
select pg_temp.as_her() as _ \gset
set local role authenticated;
select format('TAP|%s', pg_temp.tap());
reset role;

-- The real mover, as the production workflow runs it (one member).
\set limit 1
\echo MOVER|first run
\ir ../../migration/move-me.sql
select format('AFTER|%s|old_app=%s|v2=%s|ok=%s', t.check_name, t.old_app, t.v2, t.ok)
  from migration.compare_totals((select array[old_id] from mg04)) t where t.gated order by t.check_name;
select format('MOVED|request=%s|read_only=%s', (select status from public.move_requests where user_id = (select user_id from mg04)),
              exists (select 1 from public.old_app_accounts where user_id = (select user_id from mg04) and source = 'move_me'));
create temp table mg04_print as select pg_temp.her_rows() as after_move;
select format('ROWS|after the move|%s', after_move) from mg04_print;

-- A second run of the same member does nothing.
select pg_temp.as_her() as _ \gset
set local role authenticated;
select format('TAP_AGAIN|%s', pg_temp.tap());
reset role;
\echo MOVER|second run
\ir ../../migration/move-me.sql
select format('RERUN|mover again|same_rows=%s', pg_temp.her_rows() = after_move) from mg04_print;
-- Forced: a new request run on the same cutover day, then on a later day (the moved_before rule).
insert into public.move_requests (space_id, user_id, status) select space_id, user_id, 'moving' from mg04;
select format('RERUN|same day|%s|same_rows=%s',
              migration.move_one((select id from public.move_requests where user_id = (select user_id from mg04) and status = 'moving'), (select today from mg04)) ->> 'status',
              pg_temp.her_rows() = (select after_move from mg04_print));
insert into public.move_requests (space_id, user_id, status) select space_id, user_id, 'moving' from mg04;
select format('RERUN|next day|%s|already_moved=%s|same_rows=%s', r ->> 'status', coalesce(r ->> 'already_moved', 'false'),
              pg_temp.her_rows() = (select after_move from mg04_print))
  from (select migration.move_one((select id from public.move_requests where user_id = (select user_id from mg04) and status = 'moving'),
                                  (select today + 1 from mg04)) as r) x;
select format('OTHERS_AFTER|members=%s|%s', cardinality(scope),
              (select md5(string_agg(t.check_name || ':' || t.old_app || ':' || t.v2, ',' order by t.check_name))
                 from migration.compare_totals(scope) t where t.gated)) from mg04_others;

select user_id as mg04_user from mg04 \gset
rollback;
-- Nothing kept: no old-app copy, no request, no move, and move_me is still off.
select format('KEPT|old_app_rows=%s|moved_rows=%s|move_me_on=%s',
              (select count(*) from migration.old_users o join auth.users u on lower(u.email) = lower(o.email) where u.id = :'mg04_user'::uuid),
              (select count(*) from migration.id_map where new_id = :'mg04_user'::uuid),
              coalesce((select enabled::text from public.platform_flags where key = 'move_me'), 'no switch yet'));
