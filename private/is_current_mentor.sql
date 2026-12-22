-- private.is_current_mentor(p_space uuid, p_user uuid)
-- Can run it: authenticated
-- Migrations that create or patch it:
--   20270107090000_journal_sharing.sql
--   20270221192500_f19_r2_removed_members.sql

CREATE OR REPLACE FUNCTION private.is_current_mentor(p_space uuid, p_user uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.support_plans sp
     where sp.space_id = p_space and sp.user_id = p_user and sp.mentor_id = private.current_user_id()
       and sp.started_on <= private.member_today(p_user)
       and (sp.ended_on is null or sp.ended_on > private.member_today(p_user))
  ) and private.is_member(p_space)
$function$;
