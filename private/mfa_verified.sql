-- private.mfa_verified()
-- Can run it: authenticated
-- Migrations that create or patch it:
--   20270221121000_f10_admin_mfa.sql

CREATE OR REPLACE FUNCTION private.mfa_verified()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal', 'aal2') = 'aal2'
$function$;
