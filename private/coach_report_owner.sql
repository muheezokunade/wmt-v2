-- private.coach_report_owner(p_space uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222997000_coach_reports.sql

CREATE OR REPLACE FUNCTION private.coach_report_owner(p_space uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.memberships m
                  where m.space_id = p_space and m.user_id = private.current_user_id() and m.role = 'owner' and m.status = 'active')
     and public.feature_enabled('coach_report', p_space)
$function$;
