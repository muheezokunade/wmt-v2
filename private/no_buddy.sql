-- private.no_buddy(p_space uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222790000_admin_waiting.sql
--   20270222920000_solo.sql

CREATE OR REPLACE FUNCTION private.no_buddy(p_space uuid)
 RETURNS TABLE(user_id uuid, family_id uuid, why text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with free as (
    select m.user_id, private.current_family(m.user_id, p_space) as family_id, p.gender,
           private.on_full_pause(p_space, m.user_id) as paused
      from public.memberships m
      join public.profiles p on p.id = m.user_id
     where m.space_id = p_space and m.status = 'active'
       and (private.current_family(m.user_id, p_space) is not null or m.solo_since is not null) -- SOLO
       and private.current_buddy(p_space, m.user_id) is null
  )
  select f.user_id, f.family_id,
         case when f.paused then 'paused'
              -- SOLO: anyone of the same kind in the group may be their buddy, so it's the admin's to do.
              when f.family_id is null then 'pair'
              when f.gender is not null and exists (select 1 from free o where o.family_id = f.family_id and o.user_id <> f.user_id
                                                      and not o.paused and o.gender = f.gender) then 'pair'
              -- No gender yet: an admin can set it, and then pair them. That is theirs to do, so it counts.
              when f.gender is null then 'pair'
              else 'alone' end
    from free f;
$function$;
