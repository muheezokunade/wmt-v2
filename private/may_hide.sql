-- private.may_hide(p_space uuid, p_family uuid, p_reported boolean)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222470000_hide_messages.sql

CREATE OR REPLACE FUNCTION private.may_hide(p_space uuid, p_family uuid, p_reported boolean)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.has_role(p_space,'{owner,admin}')
    or (private.has_role(p_space,'{moderator}') and (p_family is null or p_reported))
$function$;
