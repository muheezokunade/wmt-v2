-- public.request_quran_circle(p_circle uuid, p_join boolean)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270101090000_quran_circle.sql

CREATE OR REPLACE FUNCTION public.request_quran_circle(p_circle uuid, p_join boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  u uuid := private.current_user_id();
  s uuid;
begin
  select space_id into s from public.quran_circles where id = p_circle and private.can_use_quran(space_id);
  if not found then raise exception 'circle_not_available' using errcode = '42501'; end if;
  if p_join then
    insert into public.quran_circle_members (circle_id,space_id,user_id,status)
    values (p_circle,s,u,'pending')
    on conflict (circle_id,user_id) do update set status = 'pending', role = 'member'
      where quran_circle_members.status in ('left','declined');
  else
    if private.quran_role(p_circle) = 'facilitator' then raise exception 'facilitator_cannot_leave' using errcode = '22023'; end if;
    update public.quran_circle_members set status = 'left', goal_week = null
      where circle_id = p_circle and user_id = u and status in ('pending','active');
  end if;
end $function$;
