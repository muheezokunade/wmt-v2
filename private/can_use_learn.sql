-- private.can_use_learn(p_space uuid)
-- Can run it: authenticated
-- Migrations that create or patch it:
--   20261231090000_learn.sql

CREATE OR REPLACE FUNCTION private.can_use_learn(p_space uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.is_member(p_space) and exists (
    select 1 from public.space_settings s where s.space_id = p_space and s.module_courses
  )
$function$;
