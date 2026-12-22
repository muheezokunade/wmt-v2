-- private.forget_file(p_file uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261208090000_you_account.sql

CREATE OR REPLACE FUNCTION private.forget_file(p_file uuid)
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  delete from public.files where id = p_file
$function$;
