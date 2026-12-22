-- private.whatsapp_on()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221490000_mt07_whatsapp.sql

CREATE OR REPLACE FUNCTION private.whatsapp_on()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ select exists (select 1 from public.platform_flags where key = 'whatsapp_messages' and enabled) $function$;
