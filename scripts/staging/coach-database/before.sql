-- COACH, staging only: run by run.sh before the coach's migration, in the same transaction.
-- The migration isn't recorded as applied. If it were, `supabase db push` would refuse every lower number after it.
set local lock_timeout = '5s';
do $$
begin
  if exists (select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
              where n.nspname in ('public', 'private') and c.relkind = 'r' and c.relname like 'coach\_%') then
    raise exception 'The coach''s tables are already here. Run undo first.' using errcode = '42P07';
  end if;
end $$;
