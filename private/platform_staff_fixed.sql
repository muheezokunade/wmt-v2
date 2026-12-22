-- private.platform_staff_fixed()
-- Can run it: only other database functions
-- Trigger: platform_staff_fixed on platform_staff
-- Migrations that create or patch it:
--   20270221470000_mt03_owner_payouts.sql

CREATE OR REPLACE FUNCTION private.platform_staff_fixed()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$ begin raise exception 'remove the row and add a new one' using errcode = 'P0001'; end; $function$;
