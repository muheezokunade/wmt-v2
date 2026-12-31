-- public.admin_save_event(p_key text, p_fields jsonb)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221850000_events.sql
--   20270222997565_event_feedback.sql

CREATE OR REPLACE FUNCTION public.admin_save_event(p_key text, p_fields jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_existing public.events;
  v_space uuid;
  v_row public.events;
begin
  if jsonb_typeof(p_fields) is distinct from 'object' then
    raise exception 'invalid_event' using errcode = '22023';
  end if;
  select * into v_existing from public.events e where e.key = p_key;
  v_space := coalesce(v_existing.space_id, (select s.id from public.spaces s where s.slug = 'wmt'));
  if v_space is null or not private.has_role(v_space, '{owner,admin}') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  begin
    insert into public.events as e
           (key, space_id, title, subline, description, starts_at, ends_at, meet_link, whatsapp_link,
            hero_image, scenes, status, published, created_by, recording_url)
    values (p_key, v_space,
            btrim(coalesce(p_fields ->> 'title', '')),
            btrim(coalesce(p_fields ->> 'subline', '')),
            coalesce(p_fields ->> 'description', ''),
            (p_fields ->> 'starts_at')::timestamptz,
            (p_fields ->> 'ends_at')::timestamptz,
            nullif(btrim(coalesce(p_fields ->> 'meet_link', '')), ''),
            nullif(btrim(coalesce(p_fields ->> 'whatsapp_link', '')), ''),
            coalesce(nullif(p_fields ->> 'hero_image', ''), 'hero'),
            coalesce(p_fields -> 'scenes', '[]'::jsonb),
            coalesce(p_fields ->> 'status', 'draft'),
            coalesce((p_fields ->> 'published')::boolean, false),
            private.current_user_id(),
            nullif(btrim(coalesce(p_fields ->> 'recording_url', '')), ''))
    on conflict (key) do update
       set title = excluded.title, subline = excluded.subline, description = excluded.description,
           starts_at = excluded.starts_at, ends_at = excluded.ends_at, meet_link = excluded.meet_link,
           whatsapp_link = excluded.whatsapp_link, hero_image = excluded.hero_image, scenes = excluded.scenes,
           recording_url = case when p_fields ? 'recording_url' then excluded.recording_url else e.recording_url end,
           status = coalesce(p_fields ->> 'status', e.status),
           published = coalesce((p_fields ->> 'published')::boolean, e.published),
           updated_at = now()
    returning * into v_row;
  exception
    when check_violation or not_null_violation or invalid_datetime_format or datetime_field_overflow
         or invalid_text_representation then
      raise exception 'invalid_event' using errcode = '22023';
  end;
  return private.event_public(v_row) || jsonb_build_object('published', v_row.published,
    'meet_link', v_row.meet_link, 'whatsapp_link', v_row.whatsapp_link, 'recording_url', v_row.recording_url);
end
$function$;
