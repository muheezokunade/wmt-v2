-- public.admin_events()
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221850000_events.sql
--   20270222997565_event_feedback.sql

CREATE OR REPLACE FUNCTION public.admin_events()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(private.event_public(e) || jsonb_build_object(
           'published', e.published, 'meet_link', e.meet_link, 'whatsapp_link', e.whatsapp_link, 'recording_url', e.recording_url,
           'count', (select count(*) from public.event_registrations r where r.event_key = e.key))
         order by e.starts_at desc, e.key), '[]'::jsonb)
    from public.events e
   where private.has_role(e.space_id, '{owner,admin}')
$function$;
