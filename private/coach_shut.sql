-- private.coach_shut(p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222893000_coach.sql

CREATE OR REPLACE FUNCTION private.coach_shut(p_user uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select (select count(*) from public.coach_consents where user_id = p_user and young) >= 2
$function$;
