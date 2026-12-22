-- private.on_pardon_panel(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221192500_f19_r2_removed_members.sql

CREATE OR REPLACE FUNCTION private.on_pardon_panel(p_space uuid, p_user uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.pardon_reviewers pr
                  where pr.space_id = p_space and pr.user_id = p_user and pr.active)
     and exists (select 1 from public.memberships m
                  where m.space_id = p_space and m.user_id = p_user and m.status = 'active')
$function$;
