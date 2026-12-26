-- public.coach_ready()
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270222893000_coach.sql

CREATE OR REPLACE FUNCTION public.coach_ready()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('calls_on', calls_on, 'consent_version', consent_version) from private.coach_settings
$function$;
