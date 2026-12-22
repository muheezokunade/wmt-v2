-- public.people(p_ids uuid[])
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221970000_people.sql

CREATE OR REPLACE FUNCTION public.people(p_ids uuid[])
 RETURNS TABLE(id uuid, first_name text, gender text, time_zone text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p.id, p.first_name,
         case when a.is_self or a.is_admin or exists (
                select 1 from public.buddy_pairs b
                 where b.ended_on is null and private.is_member(b.space_id)
                   and ((b.member_a = me.id and b.member_b = p.id) or (b.member_b = me.id and b.member_a = p.id))
              ) then p.gender end,
         case when a.is_self or a.is_admin then p.time_zone end
    from (select private.current_user_id() as id) me
    join public.profiles p on p.id = any (p_ids)
    cross join lateral (
      select p.id = me.id as is_self,
             exists (select 1 from public.memberships m
                      where m.user_id = p.id and m.status = 'active'
                        and private.has_role(m.space_id, '{owner,admin}')) as is_admin
    ) a
   where a.is_self or private.shares_space(p.id)
$function$;
