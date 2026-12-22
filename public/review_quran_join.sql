-- public.review_quran_join(p_circle uuid, p_user uuid, p_approve boolean)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270101090000_quran_circle.sql

CREATE OR REPLACE FUNCTION public.review_quran_join(p_circle uuid, p_user uuid, p_approve boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if coalesce(private.quran_role(p_circle),'') not in ('facilitator','deputy') then
    raise exception 'circle_role_required' using errcode = '42501';
  end if;
  update public.quran_circle_members set status = case when p_approve then 'active' else 'declined' end,
    joined_on = case when p_approve then private.quran_day(space_id,p_user) end
    where circle_id = p_circle and user_id = p_user and status = 'pending'
    and exists (select 1 from public.memberships m where m.space_id = quran_circle_members.space_id and m.user_id = p_user and m.status = 'active');
end $function$;
