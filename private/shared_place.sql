-- private.shared_place(p_space uuid, p_one uuid, p_two uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222920000_solo.sql

CREATE OR REPLACE FUNCTION private.shared_place(p_space uuid, p_one uuid, p_two uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select a.family_id from public.buddy_family_members a
    join public.buddy_family_members b on b.family_id = a.family_id and b.user_id = p_two and b.left_on is null
   where a.space_id = p_space and a.user_id = p_one and a.left_on is null
   limit 1
$function$;
