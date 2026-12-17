-- Schema-wide guards (01 Engineering Design 5.5, F-11). These fail CI for any
-- future table that forgets them, not just the F-05 tables.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(6);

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
        and table_name not in ('audit_log', 'webhook_events', 'payment_reconciliations') $$,
  'space_id is not null on every Space table (audit_log and webhook_events may hold platform events; payment_reconciliations the platform report, AUD-06)'
);

select is_empty(
  $$ select table_name::text || ':' || privilege_type::text
       from information_schema.role_table_grants
      where grantee = 'anon'
        and table_schema = 'public' $$,
  'anon has no privileges on any table in public'
);

select is_empty(
  $$ select n.nspname::text || '.' || p.proname::text
       from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private')
        and p.prosecdef
        and not exists (select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c where c like 'search_path=%') $$,
  'every security definer function in public and private pins its search_path'
);

select is_empty(
  $$ select jobname::text
       from cron.job
      where jobname is not null
      group by jobname
     having count(*) > 1 $$,
  'pg_cron job names are unique across owners'
);

select * from finish();
rollback;
