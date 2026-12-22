-- public.remove_push_subscription(p_endpoint text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261214090000_notifications.sql

CREATE OR REPLACE FUNCTION public.remove_push_subscription(p_endpoint text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = private.current_user_id()
$function$;
