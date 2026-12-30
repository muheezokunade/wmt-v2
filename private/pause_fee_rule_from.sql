-- private.pause_fee_rule_from()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222996000_pause_keeps_fee_date.sql

CREATE OR REPLACE FUNCTION private.pause_fee_rule_from()
 RETURNS date
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select date '2027-01-01'   -- THE DATE
$function$;
