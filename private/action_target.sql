-- private.action_target(p text)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221810000_goal_ref_action_target.sql

CREATE OR REPLACE FUNCTION private.action_target(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$ select nullif(left(btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g')), 60), '') $function$;
