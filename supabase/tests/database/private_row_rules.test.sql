-- PRIVATE-ROW-RULES (20270223014000): every private table has row rules on, the ones made later too, none forced (so the
-- functions that own them still read them), and none can be read by a signed-in member or signed out. Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(3);
select is((select string_agg(c.relname, ', ' order by c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'private' and c.relkind in ('r', 'p') and not c.relrowsecurity), null, 'every private table has row rules on');
select is((select string_agg(c.relname, ', ' order by c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'private' and c.relkind in ('r', 'p') and c.relforcerowsecurity), null, 'none forced, so their owner''s functions still read them');
select is((select string_agg(c.relname, ', ' order by c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'private' and c.relkind in ('r', 'p')
              and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('authenticated', c.oid, 'select'))), null,
  'none can be read signed out or by a member');
select * from finish();
rollback;
