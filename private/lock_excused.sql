-- private.lock_excused(p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221930000_excused_overlap.sql

CREATE OR REPLACE FUNCTION private.lock_excused(p_user uuid)
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select pg_advisory_xact_lock(hashtextextended('wmt.excused:' || p_user, 0)) $function$;
