-- private.can_use_quran(p_space uuid)
-- Can run it: authenticated
-- Migrations that create or patch it:
--   20270101090000_quran_circle.sql

CREATE OR REPLACE FUNCTION private.can_use_quran(p_space uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.is_member(p_space) and exists (
    select 1 from public.space_settings s where s.space_id = p_space and s.module_quran
  )
$function$;
