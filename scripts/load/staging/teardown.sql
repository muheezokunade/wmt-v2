-- LOAD-STAGING: removes everything seed.sql made for one run, then counts what's left (it must be 0).
--   psql "$DB_URL" -v run=<tag> -f scripts/load/staging/teardown.sql
-- It deletes the Space (its memberships, families, goals, actions, ticks, days, items and notifications go with it through
-- the schema's own on delete cascade) and the people by the ids made from the tag. It switches no rule or trigger off: if
-- one refuses, it stops and says which, and nothing is half-deleted (one transaction).
\set ON_ERROR_STOP on
\pset pager off
select :'run' ~ '^[a-z0-9]{4,24}$' as ok_tag \gset
\if :ok_tag
\else
  do $$ begin raise exception 'LOAD-STAGING: -v run=<tag> is needed'; end $$;
\endif
begin;
create temporary table load_gone on commit drop as
  select md5('load-person-' || :'run' || '-' || n)::uuid as id from generate_series(1, 1000) n;
-- The close's own queue and lock marks name the Space but have no foreign key to it, so they go first, by its id.
delete from private.day_close_queue where space_id = md5('load-space-' || :'run')::uuid;
delete from private.day_lock_marks where space_id = md5('load-space-' || :'run')::uuid;
delete from public.spaces where id = md5('load-space-' || :'run')::uuid and slug = 'load-' || :'run';
delete from auth.users u using load_gone g where u.id = g.id and u.email is null;
select (select count(*) from public.spaces where slug = 'load-' || :'run') as spaces_left,
       (select count(*) from auth.users u join load_gone g on g.id = u.id) as people_left,
       (select count(*) from public.profiles p join load_gone g on g.id = p.id) as profiles_left,
       (select count(*) from public.memberships where space_id = md5('load-space-' || :'run')::uuid) as memberships_left,
       (select count(*) from public.task_days where space_id = md5('load-space-' || :'run')::uuid) as ticks_left,
       (select count(*) from public.notifications n join load_gone g on g.id = n.user_id) as notifications_left,
       (select count(*) from private.day_close_queue where space_id = md5('load-space-' || :'run')::uuid)
         + (select count(*) from private.day_lock_marks where space_id = md5('load-space-' || :'run')::uuid) as close_marks_left
\gset
\echo 'left: spaces' :spaces_left 'people' :people_left 'profiles' :profiles_left 'memberships' :memberships_left 'ticks' :ticks_left 'notifications' :notifications_left 'close queue and marks' :close_marks_left
select (:spaces_left + :people_left + :profiles_left + :memberships_left + :ticks_left + :notifications_left + :close_marks_left) = 0 as clean \gset
\if :clean
  commit;
  \echo 'LOAD-STAGING: clean'
\else
  rollback;
  do $$ begin raise exception 'LOAD-STAGING: something was left; nothing deleted. Say what, and switch nothing off.'; end $$;
\endif
select pg_size_pretty(pg_database_size(current_database())) as database_size;
