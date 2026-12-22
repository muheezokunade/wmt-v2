-- private.current_family(p_user uuid, p_space uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261205090000_buddy_families.sql
--   20270221192500_f19_r2_removed_members.sql

CREATE OR REPLACE FUNCTION private.current_family(p_user uuid, p_space uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select m.family_id from public.buddy_family_members m
   where m.user_id = p_user and m.space_id = p_space
     and m.joined_on <= private.member_today(p_user)
     and (m.left_on is null or m.left_on > private.member_today(p_user))
     and exists (select 1 from public.memberships ms where ms.space_id = p_space and ms.user_id = p_user and ms.status = 'active')
   limit 1
$function$;
