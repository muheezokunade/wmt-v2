-- public.set_quran_circle_role(p_circle uuid, p_user uuid, p_role text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270101090000_quran_circle.sql

CREATE OR REPLACE FUNCTION public.set_quran_circle_role(p_circle uuid, p_user uuid, p_role text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.quran_role(p_circle) is distinct from 'facilitator' then raise exception 'circle_role_required' using errcode = '42501'; end if;
  if p_role is null or p_role not in ('member','deputy','checker') then raise exception 'invalid_circle_role' using errcode = '22023'; end if;
  update public.quran_circle_members set role = p_role
    where circle_id = p_circle and user_id = p_user and status = 'active' and role <> 'facilitator';
end $function$;
