-- private.current_buddy(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261216090000_grace.sql

CREATE OR REPLACE FUNCTION private.current_buddy(p_space uuid, p_user uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case when member_a = p_user then member_b else member_a end
    from public.buddy_pairs
   where space_id = p_space and kind = 'buddy' and p_user in (member_a, member_b)
     and started_on <= private.member_date(p_space, p_user)
     and (ended_on is null or private.member_date(p_space, p_user) < ended_on)
   order by started_on desc limit 1
$function$;
