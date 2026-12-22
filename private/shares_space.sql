-- private.shares_space(p_user_id uuid)
-- Can run it: authenticated
-- Migrations that create or patch it:
--   20261201130000_spaces_core.sql

CREATE OR REPLACE FUNCTION private.shares_space(p_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
      from public.memberships mine
      join public.memberships theirs on theirs.space_id = mine.space_id
     where mine.user_id = private.current_user_id()
       and mine.status = 'active'
       and theirs.user_id = p_user_id
       and theirs.status = 'active'
  )
$function$;
