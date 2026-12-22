-- private.aud08_nightly(p_apply boolean)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221457000_aud08_cron_history.sql

CREATE OR REPLACE FUNCTION private.aud08_nightly(p_apply boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '3s'
AS $function$
declare
  v_started timestamptz := clock_timestamp();
  v_affected bigint;
begin
  v_affected := private.aud08_purge_cron_history(p_apply);
  perform public.record_job_run('wmt-aud08-cron-history', v_started, true, null, v_affected);
exception when others then
  perform public.record_job_run('wmt-aud08-cron-history', v_started, false, sqlstate, null);
end
$function$;
