-- Read-only, on the old app (Muheez, 28 Dec: everyone who joined after 15 December, with how to reach them): two people whose
-- numbers are missing, and whoever signed up there since 26 December. Its whole output is encrypted (old-app-lookup.yml).
-- It names nobody: two are found by part of a hash, the rest by the day they joined.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
\echo 'The people:'
select u.id, u.username, u.created_at, u.email, u.is_active from public.users u
 where u.created_at >= '2026-12-26 00:00+01' or left(md5(u.id::text), 8) in ('745aadff', '9a194984') order by 3;
\echo 'Each readable place:'
select format('select %L as found_in, t.%I as id, t.%I::text as value from public.%I t where t.%I in (select id from public.users where created_at >= ''2026-12-26 00:00+01'' or left(md5(id::text), 8) in (''745aadff'', ''9a194984''))',
              c.relname || '.' || a.attname, k.attname, a.attname, c.relname, k.attname)
  from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
  join pg_attribute k on k.attrelid = c.oid and not k.attisdropped
                     and k.attname = case when c.relname = 'users' then 'id' else 'user_id' end and k.atttypid = 'uuid'::regtype
 where n.nspname = 'public' and c.relkind in ('r', 'v', 'm') and a.attnum > 0 and not a.attisdropped
   and a.attname ~* '(phone|whats|mobile|contact)'
   and has_column_privilege(c.oid, a.attnum, 'select') and has_column_privilege(c.oid, k.attnum, 'select')
 order by 1
\gexec
rollback;
