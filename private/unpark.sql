-- private.unpark(p_at timestamp with time zone, p_closed interval)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221540000_mt05_platform_console.sql

CREATE OR REPLACE FUNCTION private.unpark(p_at timestamp with time zone, p_closed interval)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select case when p_at > private.rules_now() + interval '438000 hours' then p_at - interval '876000 hours' else p_at end + p_closed $function$;
