-- public.admin_set_event(p_key text, p_published boolean, p_status text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221850000_events.sql

CREATE OR REPLACE FUNCTION public.admin_set_event(p_key text, p_published boolean DEFAULT NULL::boolean, p_status text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_row public.events;
begin
  select * into v_row from public.events e where e.key = p_key;
  if not found or not private.has_role(v_row.space_id, '{owner,admin}') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_status is not null and p_status not in ('draft', 'open', 'closed', 'past') then
    raise exception 'invalid_event' using errcode = '22023';
  end if;
  update public.events e
     set published = coalesce(p_published, e.published), status = coalesce(p_status, e.status), updated_at = now()
   where e.key = p_key
  returning * into v_row;
  return private.event_public(v_row) || jsonb_build_object('published', v_row.published);
end
$function$;
