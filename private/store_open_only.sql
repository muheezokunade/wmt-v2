-- private.store_open_only()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221500000_g05b_store.sql

CREATE OR REPLACE FUNCTION private.store_open_only()
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ begin if not private.store_on() then raise exception 'feature_paused' using errcode = 'P0001'; end if; end; $function$;
