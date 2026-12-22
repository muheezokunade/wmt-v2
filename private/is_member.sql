-- private.is_member(p_space_id uuid)
-- Can run it: authenticated
-- Migrations that create or patch it:
--   20261201130000_spaces_core.sql

CREATE OR REPLACE FUNCTION private.is_member(p_space_id uuid)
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
  )
$function$;
