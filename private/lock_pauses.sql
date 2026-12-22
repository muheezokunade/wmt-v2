-- private.lock_pauses(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221935000_pause_overlap.sql

CREATE OR REPLACE FUNCTION private.lock_pauses(p_space uuid, p_user uuid)
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select pg_advisory_xact_lock(hashtextextended('wmt.pause:' || p_space || ':' || p_user, 0)) $function$;
