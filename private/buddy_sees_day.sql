-- private.buddy_sees_day(p_user uuid, p_space uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222920000_solo.sql

CREATE OR REPLACE FUNCTION private.buddy_sees_day(p_user uuid, p_space uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.is_current_buddy(p_space, p_user)
     and exists (select 1 from public.memberships where space_id = p_space and user_id = p_user and status = 'active')
$function$;
