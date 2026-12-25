-- private.is_family_member(p_family uuid)
-- Can run it: authenticated
-- Migrations that create or patch it:
--   20261205090000_buddy_families.sql
--   20270221192500_f19_r2_removed_members.sql
--   20270222630000_admin_families.sql

CREATE OR REPLACE FUNCTION private.is_family_member(p_family uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.buddy_family_members m
     where m.family_id = p_family and m.user_id = (select private.current_user_id())
       and (m.left_on is null or m.left_on > private.member_today(m.user_id))
       and private.is_member(m.space_id)
  )
$function$;
