-- private.day_status_of(p_total integer, p_done integer, p_must_missed boolean, p_standard integer, p_must_rule boolean)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222898000_first_prayers.sql

CREATE OR REPLACE FUNCTION private.day_status_of(p_total integer, p_done integer, p_must_missed boolean, p_standard integer, p_must_rule boolean)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case
           when p_total = 0 then null
           when p_must_missed and p_must_rule then 'missed'
           when p_done = p_total then 'perfect'
           when p_done * 100 >= p_standard * p_total then 'met'
           else 'missed'
         end
$function$;
