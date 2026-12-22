-- public.why_paused(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221540000_mt05_platform_console.sql

CREATE OR REPLACE FUNCTION public.why_paused(p_space uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select l.details ->> 'reason' from public.audit_log l join public.spaces s on s.id = l.space_id and s.status = 'suspended'
   where l.space_id = p_space and l.action = 'platform.paused'
     and exists (select 1 from public.memberships m where m.space_id = p_space and m.user_id = private.current_user_id() and m.role = 'owner' and m.status = 'active')
   order by l.created_at desc limit 1
$function$;
