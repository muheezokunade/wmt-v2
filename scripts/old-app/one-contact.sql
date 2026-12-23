-- Read-only, on the old app (Muheez, 23 Dec): how to reach one member, for the owner. Its whole output is encrypted
-- (old-app-lookup.yml). It names nobody: the member is found by part of a hash.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
\echo 'Where a number could be, and whether this role may read it:'
select c.relname as in_table, a.attname as in_column, has_column_privilege(c.oid, a.attnum, 'select') as readable
  from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind in ('r', 'v', 'm') and a.attnum > 0 and not a.attisdropped
   and a.attname ~* '(phone|whats|mobile|contact)'
 order by 1, 2;
\echo 'The member:'
select u.id, u.username, u.email, u.is_active from public.users u where left(md5(lower(u.username)), 3) = '226';
\echo 'Each readable place:'
select format('select %L as found_in, t.%I::text as value from public.%I t where t.%I in (select id from public.users where left(md5(lower(username)), 3) = ''226'')',
              c.relname || '.' || a.attname, a.attname, c.relname, k.attname)
  from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
  join pg_attribute k on k.attrelid = c.oid and not k.attisdropped
                     and k.attname = case when c.relname = 'users' then 'id' else 'user_id' end and k.atttypid = 'uuid'::regtype
 where n.nspname = 'public' and c.relkind in ('r', 'v', 'm') and a.attnum > 0 and not a.attisdropped
   and a.attname ~* '(phone|whats|mobile|contact)'
   and has_column_privilege(c.oid, a.attnum, 'select') and has_column_privilege(c.oid, k.attnum, 'select')
 order by 1
\gexec
rollback;
