-- public.event_calendar(p_event text, p_token uuid)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221850000_events.sql

CREATE OR REPLACE FUNCTION public.event_calendar(p_event text, p_token uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
           'key', e.key, 'title', e.title, 'subline', e.subline, 'description', e.description,
           'starts_at', e.starts_at, 'ends_at', e.ends_at, 'meet_link', e.meet_link, 'whatsapp_link', e.whatsapp_link)
    from public.events e
    join public.event_registrations r on r.event_key = e.key and r.calendar_token = p_token
   where e.key = p_event and e.published
$function$;
