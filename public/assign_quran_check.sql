-- public.assign_quran_check(p_circle uuid, p_member uuid, p_checker uuid, p_portion text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270101090000_quran_circle.sql

CREATE OR REPLACE FUNCTION public.assign_quran_check(p_circle uuid, p_member uuid, p_checker uuid, p_portion text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if coalesce(private.quran_role(p_circle),'') not in ('facilitator','deputy') then
    raise exception 'circle_role_required' using errcode = '42501';
  end if;
  if p_member is not distinct from p_checker or not exists (
    select 1 from public.quran_circle_members m
    join public.memberships s on s.space_id = m.space_id and s.user_id = m.user_id and s.status = 'active'
    where m.circle_id = p_circle and m.user_id = p_member and m.status = 'active'
  ) then raise exception 'circle_member_not_available' using errcode = '42501'; end if;
  insert into public.quran_recitations (circle_id,space_id,member_id,checker_id,portion)
  select m.circle_id,m.space_id,p_member,m.user_id,btrim(p_portion)
  from public.quran_circle_members m
  join public.memberships s on s.space_id = m.space_id and s.user_id = m.user_id and s.status = 'active'
  where m.circle_id = p_circle and m.user_id = p_checker and m.status = 'active' and m.role in ('facilitator','deputy','checker')
  on conflict (circle_id,member_id,checker_id,portion) where checked_at is null do nothing;
  if not exists (select 1 from public.quran_recitations where circle_id = p_circle and member_id = p_member
      and checker_id = p_checker and portion = btrim(p_portion) and checked_at is null) then
    raise exception 'checker_not_available' using errcode = '42501';
  end if;
end $function$;
