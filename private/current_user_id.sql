-- private.current_user_id()
-- Can run it: authenticated
-- Migrations that create or patch it:
--   20261201130000_spaces_core.sql

CREATE OR REPLACE FUNCTION private.current_user_id()
 RETURNS uuid
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select auth.uid()
$function$;
