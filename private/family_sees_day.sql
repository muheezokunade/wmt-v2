-- private.family_sees_day(p_user uuid, p_space uuid)
-- Can run it: authenticated
-- Migrations that create or patch it:
--   20270221880000_family_pct.sql

CREATE OR REPLACE FUNCTION private.family_sees_day(p_user uuid, p_space uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.shares_family(p_user, p_space)
     and exists (select 1 from public.memberships
                  where space_id = p_space and user_id = p_user and status = 'active')
$function$;
