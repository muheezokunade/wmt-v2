-- Schema-wide guards (01 Engineering Design 5.5, F-11). These fail CI for any
-- future table that forgets them, not just the F-05 tables.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(4);

select is_empty(
  $$ select c.relname::text
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relkind in ('r', 'p')
        and not c.relrowsecurity $$,
  'every table in public has row-level security on'
);

select is_empty(
  $$ select tablename::text || '.' || policyname::text
       from pg_policies
      where schemaname = 'public'
        and (coalesce(qual, '') ~* 'auth\.uid' or coalesce(with_check, '') ~* 'auth\.uid') $$,
  'no policy calls auth.uid() directly; they go through private.current_user_id() (F-11)'
);

select is_empty(
  $$ select table_name::text
       from information_schema.columns
      where table_schema = 'public'
        and column_name = 'space_id'
        and is_nullable = 'YES'
        and table_name not in ('audit_log') $$,
  'space_id is not null on every Space table (audit_log may hold platform events)'
);

select is_empty(
  $$ select table_name::text || ':' || privilege_type::text
       from information_schema.role_table_grants
      where grantee = 'anon'
        and table_schema = 'public' $$,
  'anon has no privileges on any table in public'
);

select * from finish();
rollback;
