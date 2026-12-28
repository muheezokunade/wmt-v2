-- private.settle_buddy_pair(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222920000_solo.sql

CREATE OR REPLACE FUNCTION private.settle_buddy_pair(p_space uuid, p_user uuid)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  update public.buddy_pairs bp set family_id = x.family_id
    from (select id, private.shared_place(p_space, member_a, member_b) as family_id from public.buddy_pairs
           where space_id = p_space and kind = 'buddy' and ended_on is null and p_user in (member_a, member_b)) x
   where bp.id = x.id and bp.family_id is distinct from x.family_id
$function$;
