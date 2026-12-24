-- public.admin_sign_in_codes(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222400000_sign_in_emails.sql

CREATE OR REPLACE FUNCTION public.admin_sign_in_codes(p_space uuid)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.require_admin(p_space);
  return private.sign_in_codes_24h();
end $function$;
