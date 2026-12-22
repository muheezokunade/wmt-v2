-- public.read_job_health()
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221101000_f07_heartbeat.sql

CREATE OR REPLACE FUNCTION public.read_job_health()
 RETURNS TABLE(job text, state text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ select * from private.job_health(now()); $function$;
