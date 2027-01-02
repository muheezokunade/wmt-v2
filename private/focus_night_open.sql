-- private.focus_night_open(p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222997596_focus_night.sql

CREATE OR REPLACE FUNCTION private.focus_night_open(p_user uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((select s.everyone from private.focus_night_settings s), false)
      or exists (select 1 from private.focus_night_people p where p.user_id = p_user)
$function$;
