-- public.public_events(p_limit integer)
-- Can run it: anon, authenticated, service_role
-- Migrations that create or patch it:
--   20270221850000_events.sql

CREATE OR REPLACE FUNCTION public.public_events(p_limit integer DEFAULT 3)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(private.event_public(e) order by e.starts_at, e.key), '[]'::jsonb)
    from (select * from public.events e
           where e.published and e.status = 'open' and e.ends_at > now()
           order by e.starts_at, e.key
           limit least(greatest(coalesce(p_limit, 3), 1), 10)) e
$function$;
