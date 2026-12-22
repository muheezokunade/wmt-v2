-- public.read_ledger_integrity()
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221103000_f18_ledger_integrity.sql

CREATE OR REPLACE FUNCTION public.read_ledger_integrity()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ select private.ledger_integrity(null); $function$;
