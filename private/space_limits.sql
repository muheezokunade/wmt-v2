-- private.space_limits(p_space uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221460000_mt04_platform_plans.sql

CREATE OR REPLACE FUNCTION private.space_limits(p_space uuid)
 RETURNS TABLE(plan_key text, max_members integer, max_admins integer, ended boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p.key, p.max_members, p.max_admins, s.status = 'ended'
    from public.space_platform_plans s
    join public.platform_plans p on p.key = s.plan_key
   where s.space_id = p_space and not s.exempt
     and exists (select 1 from public.platform_flags f where f.key = 'platform_plans' and f.enabled)
$function$;
