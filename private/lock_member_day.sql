-- private.lock_member_day(p_space uuid, p_user uuid, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221220000_a01_day_close_sync.sql

CREATE OR REPLACE FUNCTION private.lock_member_day(p_space uuid, p_user uuid, p_day date)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select pg_advisory_xact_lock(hashtextextended(p_space::text || ':' || p_user::text, 911350731));
$function$;
