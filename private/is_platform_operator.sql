-- private.is_platform_operator()
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221460000_mt04_platform_plans.sql
--   20270221540000_mt05_platform_console.sql

CREATE OR REPLACE FUNCTION private.is_platform_operator()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.spaces s where s.slug = 'wmt' and private.has_role(s.id, '{owner}'))
$function$;
