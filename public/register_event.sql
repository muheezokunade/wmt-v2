-- public.register_event(p_event text, p_first_name text, p_email text, p_whatsapp text, p_reminder boolean, p_contact boolean)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221850000_events.sql

CREATE OR REPLACE FUNCTION public.register_event(p_event text, p_first_name text, p_email text, p_whatsapp text, p_reminder boolean DEFAULT false, p_contact boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_event public.events;
  v_first text := btrim(regexp_replace(coalesce(p_first_name, ''), '\s+', ' ', 'g'));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_token uuid;
begin
  select * into v_event from public.events e where e.key = p_event;
  if not found or not v_event.published then
    raise exception 'event_not_found' using errcode = '22023';
  end if;
  if v_event.status <> 'open' or v_event.ends_at <= now() then
    raise exception 'event_closed' using errcode = '22023';
  end if;
  if char_length(v_first) not between 1 and 80
     or char_length(v_email) > 254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     or coalesce(p_whatsapp, '') !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'invalid_registration' using errcode = '22023';
  end if;
  insert into public.event_registrations as r (event_key, first_name, email, whatsapp, reminder_ok, contact_ok)
  values (p_event, v_first, v_email, p_whatsapp, coalesce(p_reminder, false), coalesce(p_contact, false))
  on conflict (event_key, email) do update
     set first_name = excluded.first_name, whatsapp = excluded.whatsapp, reminder_ok = excluded.reminder_ok,
         contact_ok = excluded.contact_ok, source = 'web', updated_at = now()
  returning r.calendar_token into v_token;
  return jsonb_build_object(
    'title', v_event.title, 'starts_at', v_event.starts_at, 'ends_at', v_event.ends_at,
    'meet_link', v_event.meet_link, 'whatsapp_link', v_event.whatsapp_link, 'token', v_token);
end
$function$;
