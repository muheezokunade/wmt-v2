-- public.record_job_run(p_job text, p_started_at timestamp with time zone, p_ok boolean, p_error_code text, p_processed_rows bigint)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221101000_f07_heartbeat.sql

CREATE OR REPLACE FUNCTION public.record_job_run(p_job text, p_started_at timestamp with time zone, p_ok boolean, p_error_code text DEFAULT NULL::text, p_processed_rows bigint DEFAULT NULL::bigint)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  insert into private.job_runs(job,started_at,finished_at,ok,error_code,processed_rows)
    values (p_job,p_started_at,clock_timestamp(),p_ok,
      case when p_ok then null else coalesce(p_error_code,'FAILED') end,p_processed_rows);
$function$;
