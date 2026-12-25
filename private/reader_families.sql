-- private.reader_families()
-- Can run it: authenticated
-- Migrations that create or patch it:
--   20270222630000_admin_families.sql

CREATE OR REPLACE FUNCTION private.reader_families()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER ROWS 5
 SET search_path TO ''
AS $function$
  select m.family_id from public.buddy_family_members m
   where m.user_id = (select private.current_user_id()) and private.is_family_member(m.family_id)
$function$;
