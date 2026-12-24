-- private.shares_family(p_user uuid, p_space uuid)
-- Can run it: authenticated
-- Migrations that create or patch it:
--   20261205090000_buddy_families.sql
--   20270221125000_a02_family_space.sql
--   20270221192500_f19_r2_removed_members.sql
--   20270222550000_today_cost.sql

CREATE OR REPLACE FUNCTION private.shares_family(p_user uuid, p_space uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
      from public.buddy_family_members mine
      join public.buddy_family_members theirs on theirs.family_id = mine.family_id
     where mine.user_id = (select private.current_user_id())
       and mine.space_id = p_space
       and theirs.space_id = p_space
       and theirs.user_id = p_user
       and (mine.left_on is null or mine.left_on > private.member_today(mine.user_id))
       and (theirs.left_on is null or theirs.left_on > private.member_today(mine.user_id))
  )
  and private.is_member(p_space)
  and exists (select 1 from public.memberships m where m.space_id = p_space and m.user_id = p_user and m.status = 'active')
$function$;
