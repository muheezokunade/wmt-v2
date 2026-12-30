-- private.coach_nightly()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222893000_coach.sql
--   20270222997000_coach_reports.sql

CREATE OR REPLACE FUNCTION private.coach_nightly()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '3s'
AS $function$
declare
  v_started timestamptz := clock_timestamp();
  v_gone bigint;
begin
  delete from public.coach_sessions c
   where c.created_at < now() - interval '30 days'
      or (c.changed_at < now() - interval '1 day' and exists
           (select 1 from public.coach_turns t where t.session_id = c.id and t.reply ->> 'kind' = 'distress'));
  get diagnostics v_gone = row_count;
  delete from public.coach_turns where reply is null and created_at < now() - interval '1 day';
  delete from private.coach_calls where started_at < now() - interval '13 months';
  delete from public.coach_reports where created_at < now() - interval '30 days';
  perform public.record_job_run('wmt-coach-cleanup', v_started, true, null, v_gone);
exception when others then
  perform public.record_job_run('wmt-coach-cleanup', v_started, false, sqlstate, null);
end;
$function$;
