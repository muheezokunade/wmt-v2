-- private.aud08_purge_cron_history(p_apply boolean)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221457000_aud08_cron_history.sql
--   20270221600000_aud2_07b_cleanup_deletes.sql

CREATE OR REPLACE FUNCTION private.aud08_purge_cron_history(p_apply boolean DEFAULT false)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_ids bigint[];
  v_n bigint;
begin
  if not pg_try_advisory_xact_lock(335, 8) then
    raise exception 'AUD-08 already running' using errcode = '55P03';
  end if;
  v_ids := array(select runid from cron.job_run_details
                  where end_time < now() - interval '30 days'
                  order by runid limit 50000);
  if p_apply is not true then
    return cardinality(v_ids);
  end if;
  delete from cron.job_run_details where runid = any(v_ids) and end_time < now() - interval '30 days';
  get diagnostics v_n = row_count;
  return v_n;
end
$function$;
