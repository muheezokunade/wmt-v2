-- public.pardonable_days(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261216090000_grace.sql

CREATE OR REPLACE FUNCTION public.pardonable_days(p_space uuid)
 RETURNS TABLE(member_id uuid, first_name text, day date)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with me as (select private.current_user_id() as id),
       buddy as (select b.id from me, lateral (select private.current_buddy(p_space, me.id) as id) b where b.id is not null)
  select r.user_id, p.first_name, r.day
    from public.day_results r
    join buddy on buddy.id = r.user_id
    join public.profiles p on p.id = r.user_id
   where r.space_id = p_space and r.status = 'missed'
     and private.current_buddy(p_space, r.user_id) = (select id from me)
     and r.day >= private.member_date(p_space, r.user_id) - 7
     and not exists (select 1 from public.pardon_requests q where q.space_id = p_space and q.member_id = r.user_id and q.day = r.day)
   order by r.day desc
$function$;
