-- private.event_public(e events)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221850000_events.sql

CREATE OR REPLACE FUNCTION private.event_public(e events)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'key', e.key, 'title', e.title, 'subline', e.subline, 'description', e.description,
    'starts_at', e.starts_at, 'ends_at', e.ends_at, 'hero_image', e.hero_image, 'scenes', e.scenes,
    'status', e.status,
    'ended', e.status in ('closed', 'past') or e.ends_at <= now())
$function$;
