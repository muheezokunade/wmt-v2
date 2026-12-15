-- MG-04: the "Move me" mover. Claims up to :limit queued requests and moves each member alone,
-- all or nothing (migration.move_one: MG-01's steps, then MG-02's totals check scoped to her).
-- Then it re-runs MG-02's totals check for everyone "Move me" has moved, and fails if any differs.
-- Needs a fresh old-app export loaded first (export-old.sql, load-export.sql). Counts and check
-- names only: no names, emails or ids reach the output.
--
--   psql "$DB_URL" -v limit=1 -f scripts/migration/move-me.sql            (cutover: today, Lagos)
--   psql "$DB_URL" -v limit=1 -v cutover=YYYY-MM-DD -f scripts/migration/move-me.sql
\set ON_ERROR_STOP on
set client_min_messages = warning;
\if :{?limit}
\else
  \set limit 1
\endif
\if :{?cutover}
\else
  select (now() at time zone 'Africa/Lagos')::date as cutover \gset
\endif
select (:'limit')::int between 1 and 5 as limit_ok \gset
\if :limit_ok
\else
  \echo 'limit must be 1 to 5 (one member at a time at first).'
  \quit
\endif

drop table if exists move_me_claimed;
create temp table move_me_claimed as select id from public.claim_move_requests(:'limit'::int) id;
select count(*) as requests_claimed from move_me_claimed;

-- One member per statement, so each move commits (or rolls back) on its own.
\o /dev/null
select format('select migration.move_one(%L, %L)', id, :'cutover') from move_me_claimed \gexec
\o
select r.status, count(*) as members from public.move_requests r join move_me_claimed c using (id) group by r.status order by 1;
select f as failed_check, count(*) as members
  from public.move_requests r join move_me_claimed c using (id), unnest(r.failed_checks) f
 where r.status = 'kept_on_old_app' group by f order by 1;

-- MG-02 again, for every member "Move me" has moved so far. Raises (and fails the run) on a mismatch.
\echo 'MG-02 totals for everyone moved by Move me:'
select t.check_name, t.old_app, t.v2, t.ok
  from migration.compare_totals((select coalesce(array_agg(m.old_id::uuid), '{}')
                                   from public.old_app_accounts a
                                   join migration.id_map m on m.old_table = 'users' and m.new_id = a.user_id
                                  where a.source = 'move_me')) t
 where t.gated order by 1;
select migration.assert_compare((select coalesce(array_agg(m.old_id::uuid), '{}')
                                   from public.old_app_accounts a
                                   join migration.id_map m on m.old_table = 'users' and m.new_id = a.user_id
                                  where a.source = 'move_me'));
\echo 'MG-02: every gated check matches.'
