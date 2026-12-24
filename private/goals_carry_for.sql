-- private.goals_carry_for(p_space uuid, p_user uuid, p_month date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222420000_goals_carry_on.sql

CREATE OR REPLACE FUNCTION private.goals_carry_for(p_space uuid, p_user uuid, p_month date)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ select true $function$;
