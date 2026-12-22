-- private.slug_from(p_name text)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221520000_mt01_create_space.sql

CREATE OR REPLACE FUNCTION private.slug_from(p_name text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case when char_length(s) >= 3 then s else 'space' || case when s = '' then '' else '-' || s end end
    from (select rtrim(left(trim(both '-' from regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g')), 34), '-') as s) x
$function$;
