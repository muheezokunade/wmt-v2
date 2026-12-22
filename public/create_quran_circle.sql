-- public.create_quran_circle(p_space uuid, p_name text, p_goal text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270101090000_quran_circle.sql

CREATE OR REPLACE FUNCTION public.create_quran_circle(p_space uuid, p_name text, p_goal text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  u uuid := private.current_user_id();
  c uuid;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  insert into public.quran_circles (space_id,name,goal)
  values (p_space,btrim(p_name),btrim(coalesce(p_goal,''))) returning id into c;
  insert into public.quran_circle_members (circle_id,space_id,user_id,status,role,joined_on)
  values (c,p_space,u,'active','facilitator',private.quran_day(p_space,u));
  return c;
end $function$;
