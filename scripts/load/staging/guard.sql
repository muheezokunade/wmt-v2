-- LOAD-STAGING: run before seeding (-v phase=before) and once a minute during the run (-v phase=during). It fails (exit 3)
-- when the run must stop: the database too big, or too many connections in use. Counts only.
\set ON_ERROR_STOP on
\pset pager off
select pg_database_size(current_database()) / 1048576 as mb,
       (select count(*) from pg_stat_activity where datname = current_database()) as connections \gset
\echo 'LOAD-STAGING guard:' :mb 'MB,' :connections 'connections'
select case when :'phase' = 'before' then :mb + 150 > 400 else :mb > 450 end or :connections > 50 as stop \gset
\if :stop
  do $$ begin raise exception 'LOAD-STAGING: stop (size or connections over the plan''s limit)'; end $$;
\endif
