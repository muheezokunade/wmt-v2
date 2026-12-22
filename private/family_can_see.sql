-- private.family_can_see(p_user uuid, p_space uuid)
-- Can run it: authenticated
-- Migrations that create or patch it:
--   20261205090000_buddy_families.sql
--   20270221125000_a02_family_space.sql

CREATE OR REPLACE FUNCTION private.family_can_see(p_user uuid, p_space uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.shares_family(p_user, p_space)
     and exists (select 1 from public.memberships
                  where space_id = p_space and user_id = p_user and status = 'active'
                    and family_visibility_at is not null)
$function$;
