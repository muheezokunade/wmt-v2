-- private.quran_role(p_circle uuid)
-- Can run it: authenticated
-- Migrations that create or patch it:
--   20270101090000_quran_circle.sql

CREATE OR REPLACE FUNCTION private.quran_role(p_circle uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select role from public.quran_circle_members
  where circle_id = p_circle and user_id = private.current_user_id() and status = 'active'
    and private.can_use_quran(space_id)
$function$;
