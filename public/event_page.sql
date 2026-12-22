-- public.event_page(p_key text)
-- Can run it: anon, authenticated, service_role
-- Migrations that create or patch it:
--   20270221850000_events.sql

CREATE OR REPLACE FUNCTION public.event_page(p_key text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.event_public(e) from public.events e where e.key = p_key and e.published
$function$;
