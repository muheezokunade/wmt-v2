-- private.account_files(p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261208090000_you_account.sql

CREATE OR REPLACE FUNCTION private.account_files(p_user uuid)
 RETURNS TABLE(id uuid, r2_key text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select id, r2_key from public.files where owner_id = p_user
$function$;
