-- private.compulsory_left(r day_results)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222997500_prayers_apart.sql

CREATE OR REPLACE FUNCTION private.compulsory_left(r day_results)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select r.status = 'missed' and not r.blocked and private.prayers_apart_on(r.space_id, r.day)
     and private.missed_reason(r) = 'must'
$function$;
