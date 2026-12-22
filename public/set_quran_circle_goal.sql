-- public.set_quran_circle_goal(p_circle uuid, p_done boolean)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270101090000_quran_circle.sql

CREATE OR REPLACE FUNCTION public.set_quran_circle_goal(p_circle uuid, p_done boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.quran_role(p_circle) is null then raise exception 'circle_role_required' using errcode = '42501'; end if;
  update public.quran_circle_members m set goal_week = case when p_done
      then date_trunc('week',private.rules_now() at time zone s.default_time_zone)::date end
    from public.space_settings s
   where m.circle_id = p_circle and m.user_id = private.current_user_id() and m.status = 'active' and s.space_id = m.space_id;
end $function$;
