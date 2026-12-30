-- public.coach_stop(p_young boolean)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222893000_coach.sql
--   20270222997000_coach_reports.sql

CREATE OR REPLACE FUNCTION public.coach_stop(p_young boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  update public.coach_consents set stopped_at = now(), young = coalesce(p_young, false) where user_id = v_user and stopped_at is null;
  delete from public.coach_reports where user_id = v_user;
  delete from public.coach_sessions where user_id = v_user;
  return private.coach_shut(v_user);
end;
$function$;
