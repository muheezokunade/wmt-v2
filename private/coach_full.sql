-- private.coach_full()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222893000_coach.sql

CREATE OR REPLACE FUNCTION private.coach_full()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select (select count(*) from public.coach_consents where stopped_at is null) >= (select max_members from private.coach_settings)
$function$;
