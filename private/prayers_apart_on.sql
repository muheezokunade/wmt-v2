-- private.prayers_apart_on(p_space uuid, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222997500_prayers_apart.sql

CREATE OR REPLACE FUNCTION private.prayers_apart_on(p_space uuid, p_day date)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((select p_day >= s.prayers_apart_from from public.space_settings s where s.space_id = p_space), false)
$function$;
