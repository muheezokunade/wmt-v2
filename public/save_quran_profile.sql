-- public.save_quran_profile(p_space uuid, p_start_page integer, p_goal integer, p_focus text, p_unit text, p_target integer)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270101090000_quran_circle.sql

CREATE OR REPLACE FUNCTION public.save_quran_profile(p_space uuid, p_start_page integer, p_goal integer, p_focus text, p_unit text, p_target integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  insert into public.quran_profiles (space_id,user_id,start_page,monthly_goal,focus,unit,target)
  values (p_space,private.current_user_id(),p_start_page,p_goal,btrim(p_focus),btrim(p_unit),p_target)
  on conflict (space_id,user_id) do update
    set start_page = excluded.start_page, monthly_goal = excluded.monthly_goal, focus = excluded.focus,
        unit = excluded.unit, target = excluded.target;
end $function$;
