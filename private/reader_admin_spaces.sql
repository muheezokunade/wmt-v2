-- private.reader_admin_spaces()
-- Can run it: authenticated
-- Migrations that create or patch it:
--   20270222630000_admin_families.sql

CREATE OR REPLACE FUNCTION private.reader_admin_spaces()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER ROWS 5
 SET search_path TO ''
AS $function$
  select m.space_id from public.memberships m
   where m.user_id = (select private.current_user_id()) and private.has_role(m.space_id, '{owner,admin}')
$function$;
