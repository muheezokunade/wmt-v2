-- private.valid_quran_reader_ayah(p_ayah text)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221091000_quran_reader_place.sql

CREATE OR REPLACE FUNCTION private.valid_quran_reader_ayah(p_ayah text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select coalesce(p_ayah ~ '^([1-9]|[1-9][0-9]|10[0-9]|11[0-4]):([1-9]|[1-9][0-9]|1[0-9][0-9]|2[0-7][0-9]|28[0-6])$', false)
$function$;
