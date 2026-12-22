-- public.add_quran_meeting(p_circle uuid, p_title text, p_start timestamp with time zone)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270101090000_quran_circle.sql

CREATE OR REPLACE FUNCTION public.add_quran_meeting(p_circle uuid, p_title text, p_start timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if coalesce(private.quran_role(p_circle),'') not in ('facilitator','deputy') then raise exception 'circle_role_required' using errcode = '42501'; end if;
  if p_start <= private.rules_now() or not isfinite(p_start) then raise exception 'meeting_date_passed' using errcode = '22023'; end if;
  insert into public.quran_meetings (circle_id,space_id,title,starts_at)
  select id,space_id,btrim(p_title),p_start from public.quran_circles where id = p_circle;
end $function$;
