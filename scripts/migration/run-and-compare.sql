-- MG-02: runs the move on the SCRATCH database (each step idempotent), then compares totals with the old app.
-- Prints counts only: no names, emails or ids.
--   psql "$SCRATCH_DB_URL" -f scripts/migration/run-and-compare.sql
\set ON_ERROR_STOP on
\echo 'Step 1-5 (members, families, pairs, goals, check-ins):'
select migration.run();
select to_regprocedure('migration.run_history(text,date)') is not null as has_history,
       to_regprocedure('migration.run_records(text,date)') is not null as has_records \gset
\if :has_history
  \echo 'Steps 5b-9 (leave, closing days, coins, belt floor, obligations):'
  select migration.run_history();
\endif
\if :has_records
  \echo 'Steps 10-11 (payments, journal):'
  select migration.run_records();
\endif

\echo 'Totals, old app vs v2 (moved members only):'
-- A table only exists once the slice that loads it is on main; a WHERE on a missing table still fails
-- when the query is parsed (run 47408984659), so each comparison is guarded in psql instead.
select to_regclass('migration.old_coin_transactions') is not null as has_coins,
       to_regclass('migration.old_belt_history') is not null and to_regclass('public.member_belts') is not null as has_belts \gset
create temp view moved as select old_id::uuid as old_id, new_id from migration.id_map where old_table = 'users';
select 'members' as what, (select count(*) from migration.old_users)::bigint as old_app, (select count(*) from moved)::bigint as v2
union all
select 'check-ins', (select count(*) from migration.old_checkins c where c.user_id in (select old_id from moved)),
       (select count(*) from public.task_days d where d.owner_id in (select new_id from moved));
\if :has_coins
  select 'coins (sum)' as what,
         coalesce((select sum(amount) from migration.old_coin_transactions c where c.user_id in (select old_id from moved)), 0) as old_app,
         coalesce((select sum(coins) from public.member_stats s
                   where s.space_id = (select id from public.spaces where slug = 'wmt') and s.user_id in (select new_id from moved)), 0) as v2;
\else
  \echo 'coins: not compared (old coin transactions are loaded once MG-01 slice 2 is on main)'
\endif
\if :has_belts
  select 'members with a belt above White' as what,
         (select count(distinct user_id) from migration.old_belt_history where lower(to_belt) !~ 'white' and user_id in (select old_id from moved)) as old_app,
         (select count(distinct user_id) from public.member_belts b where b.rank > 0 and b.user_id in (select new_id from moved)) as v2;
\else
  \echo 'belts: not compared (old belt history is loaded once MG-01 slice 2 is on main)'
\endif

\echo 'For an admin (counts by kind; details stay in migration.issues on staging):'
select kind, count(*) from migration.issues group by kind order by kind;
