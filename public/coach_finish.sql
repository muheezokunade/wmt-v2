-- public.coach_finish(p_session uuid, p_saved boolean)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222893000_coach.sql

CREATE OR REPLACE FUNCTION public.coach_finish(p_session uuid, p_saved boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  update public.coach_sessions set state = case when p_saved then 'saved' else 'ended' end, changed_at = now()
   where id = p_session and user_id = v_user and state = 'open';
end;
$function$;
