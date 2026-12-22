-- private.belt_lines()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270110090000_belts.sql

CREATE OR REPLACE FUNCTION private.belt_lines()
 RETURNS TABLE(belt text, rank smallint, xp integer)
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  values ('white', 0::smallint, 0), ('yellow', 1::smallint, 1000), ('green', 2::smallint, 4000),
         ('blue', 3::smallint, 9000), ('brown', 4::smallint, 18000), ('black', 5::smallint, 36000)
$function$;
