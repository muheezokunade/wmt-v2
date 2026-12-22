-- public.report_notification(p_id uuid, p_sent boolean, p_error text, p_gone_endpoints text[])
-- Can run it: service_role
-- Migrations that create or patch it:
--   20261214090000_notifications.sql

CREATE OR REPLACE FUNCTION public.report_notification(p_id uuid, p_sent boolean, p_error text DEFAULT NULL::text, p_gone_endpoints text[] DEFAULT '{}'::text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update public.notifications
     set push_status = case when p_sent then 'sent' else 'failed' end,
         sent_at = case when p_sent then private.rules_now() end,
         error = left(p_error, 300)
   where id = p_id and push_status = 'sending';
  delete from public.push_subscriptions where endpoint = any (p_gone_endpoints);
  update public.push_subscriptions set last_used_at = now()
   where p_sent and user_id = (select user_id from public.notifications where id = p_id);
end;
$function$;
