-- public.admin_event_registrations(p_event text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221850000_events.sql
--   20270222800000_owner_only.sql

CREATE OR REPLACE FUNCTION public.admin_event_registrations(p_event text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_space uuid := (select e.space_id from public.events e where e.key = p_event);
begin
  if v_space is null or not private.has_role(v_space, '{owner,admin}') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'event', p_event,
    'count', (select count(*) from public.event_registrations r where r.event_key = p_event),
    'registrations', coalesce((
      select jsonb_agg(jsonb_build_object(
               'first_name', r.first_name, 'email', r.email, 'whatsapp', r.whatsapp,
               'reminder_ok', r.reminder_ok, 'contact_ok', r.contact_ok, 'source', r.source,
               'created_at', r.created_at)
             order by r.created_at desc, r.email)
        from public.event_registrations r where r.event_key = p_event and private.is_owner(v_space)), '[]'::jsonb)); /* OWNER-ONLY */
end
$function$;
