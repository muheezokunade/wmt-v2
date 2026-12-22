-- private.is_current_buddy(p_space uuid, p_user uuid)
-- Can run it: authenticated
-- Migrations that create or patch it:
--   20270107090000_journal_sharing.sql
--   20270221192500_f19_r2_removed_members.sql

CREATE OR REPLACE FUNCTION private.is_current_buddy(p_space uuid, p_user uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.buddy_pairs bp
     where bp.space_id = p_space and bp.kind = 'buddy'
       and private.current_user_id() in (bp.member_a, bp.member_b) and p_user in (bp.member_a, bp.member_b)
       and p_user <> private.current_user_id()
       and bp.started_on <= private.member_today(private.current_user_id())
       and (bp.ended_on is null or bp.ended_on > private.member_today(private.current_user_id()))
  ) and private.is_member(p_space)
$function$;
