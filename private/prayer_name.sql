-- private.prayer_name(p_key text, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222997500_prayers_apart.sql

CREATE OR REPLACE FUNCTION private.prayer_name(p_key text, p_day date)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case when p_key = 'dhuhr' and extract(isodow from p_day) = 5 then 'Jumu''ah (or Dhuhr)' else initcap(p_key) end
$function$;
