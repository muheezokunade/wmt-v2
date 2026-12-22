-- private.a06_nightly(p_apply boolean, p_member_data boolean)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221400000_a06_prune.sql
--   20270221600000_aud2_07b_cleanup_deletes.sql

CREATE OR REPLACE FUNCTION private.a06_nightly(p_apply boolean DEFAULT false, p_member_data boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '3s'
AS $function$
declare
  started timestamptz := clock_timestamp();
  affected bigint;
begin
  affected := private.a06_prune(p_apply, p_member_data);
  perform public.record_job_run('wmt-a06-prune',started,true,null,affected);
exception when others then
  perform public.record_job_run('wmt-a06-prune',started,false,sqlstate,null);
end
$function$;
