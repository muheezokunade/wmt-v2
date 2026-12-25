-- private.has_role(p_space_id uuid, p_roles space_role[])
-- Can run it: authenticated
-- Migrations that create or patch it:
--   20261201130000_spaces_core.sql
--   20270221121000_f10_admin_mfa.sql
--   20270222800000_owner_only.sql

CREATE OR REPLACE FUNCTION private.has_role(p_space_id uuid, p_roles space_role[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.memberships m
     where m.space_id = p_space_id
       and m.user_id = private.current_user_id()
       and m.status = 'active'
       and case when m.role in ('owner', 'admin') and not private.mfa_verified()
                then 'member' = any (p_roles)
                else m.role = any (p_roles) end
  )
$function$;
