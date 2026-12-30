-- public.coach_report_answer(p_user uuid, p_space uuid, p_turn uuid)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270222997000_coach_reports.sql

CREATE OR REPLACE FUNCTION public.coach_report_answer(p_user uuid, p_space uuid, p_turn uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((select jsonb_build_object('reply', r) from private.coach_report_reply(p_user, p_space, p_turn) r where r is not null), '{"error":"gone"}'::jsonb)
$function$;
