-- private.coach_report_reply(p_user uuid, p_space uuid, p_turn uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222997000_coach_reports.sql

CREATE OR REPLACE FUNCTION private.coach_report_reply(p_user uuid, p_space uuid, p_turn uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select t.reply from public.coach_turns t
   where t.id = p_turn and t.user_id = p_user and t.space_id = p_space and t.reply ->> 'kind' in ('ask', 'plan')
     and private.coach_open_for(p_user) and not private.coach_shut(p_user)
     and exists (select 1 from public.coach_consents c where c.user_id = p_user and c.stopped_at is null)
     and exists (select 1 from public.memberships m where m.user_id = p_user and m.space_id = p_space and m.status = 'active')
     and public.feature_enabled('coach', p_space) and public.feature_enabled('coach_report', p_space)
$function$;
