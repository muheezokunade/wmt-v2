-- private.member_date(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261216090000_grace.sql

CREATE OR REPLACE FUNCTION private.member_date(p_space uuid, p_user uuid)
 RETURNS date
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ select (private.rules_now() at time zone private.member_time_zone(p_space, p_user))::date $function$;
