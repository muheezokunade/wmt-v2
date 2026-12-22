-- public.mark_webhook_event(p_id uuid, p_result text)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20261230090000_payment_webhooks.sql

CREATE OR REPLACE FUNCTION public.mark_webhook_event(p_id uuid, p_result text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  update public.webhook_events
     set attempts = attempts + 1,
         result = p_result,
         processed_at = case when private.webhook_final(p_result) then now() end,
         retry_after = case when private.webhook_final(p_result) then null else now() + interval '5 minutes' end,
         error = case when p_result in ('applied', 'already', 'ignored') then null else p_result end
   where id = p_id
$function$;
