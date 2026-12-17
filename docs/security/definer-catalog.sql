-- F-19 (#272): the source of truth for who can call each SECURITY DEFINER function.
-- Read-only. Run on a freshly migrated local database (`supabase db start`) or on staging,
-- never on production. Compare with docs/security/f19-definer-inventory.md, which is a static read.
select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as function,
       has_function_privilege('anon', p.oid, 'execute')          as anon,
       has_function_privilege('authenticated', p.oid, 'execute') as members,
       has_function_privilege('service_role', p.oid, 'execute')  as service_role,
       coalesce(array_to_string(p.proconfig, ', '), '') like '%search_path%' as search_path_set,
       pg_get_userbyid(p.proowner) as owner
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where p.prosecdef
   and n.nspname not in ('pg_catalog', 'information_schema', 'auth', 'storage', 'realtime',
                         'extensions', 'graphql', 'graphql_public', 'pgsodium', 'vault', 'supabase_functions')
 order by anon desc, members desc, function;
