-- private.run_job(p_job text)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221101000_f07_heartbeat.sql
--   20270221250000_f03_day_close.sql
--   20270222560000_goals_catch_up.sql

CREATE OR REPLACE FUNCTION private.run_job(p_job text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_started timestamptz := clock_timestamp(); v_error text;
begin
  case p_job
    when 'wmt-close-due-days' then perform private.close_due_days(); return;
    when 'wmt-queue-notifications' then perform private.queue_due_notifications(); return;
    when 'wmt-expire-extension-requests' then perform private.expire_extension_requests();
    when 'wmt-trial-payments' then perform private.trial_payments();
    when 'wmt-block-lapsed-memberships' then perform private.block_lapsed_memberships();
    when 'wmt-renewal-reminders' then perform private.renewal_reminders();
    when 'wmt-expire-pardons' then perform private.expire_pardons();
    when 'queue-learn-milestones' then perform private.queue_learn_milestones();
    when 'wmt-end-cancelled-memberships' then perform private.end_cancelled_memberships();
    when 'wmt-family-prompts' then perform private.post_family_prompts();
    else raise exception 'Unknown cron job' using errcode='22023';
  end case;
  perform public.record_job_run(p_job,v_started,true);
exception when others then
  get stacked diagnostics v_error = returned_sqlstate;
  perform public.record_job_run(p_job,v_started,false,v_error);
end;
$function$;
