-- public.sign_in_codes_sent()
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270222400000_sign_in_emails.sql

CREATE OR REPLACE FUNCTION public.sign_in_codes_sent()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ select private.sign_in_codes_24h(); $function$;
