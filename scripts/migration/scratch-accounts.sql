-- MG-02 (scratch database only): an account for every member in the export, so migration.run can
-- match them by email. Only for the throwaway database in the CI runner; the real move at launch
-- creates accounts through Supabase Auth's admin API instead.
\set ON_ERROR_STOP on
insert into auth.users (id, email)
select gen_random_uuid(), lower(btrim(o.email))
  from migration.old_users o
 where o.email ~ '^[^@[:space:]]+@[^@[:space:]]+$'
   and not exists (select 1 from auth.users a where lower(a.email) = lower(btrim(o.email)));
