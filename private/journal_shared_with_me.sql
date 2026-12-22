-- private.journal_shared_with_me(p_space uuid, p_user uuid, p_share text[])
-- Can run it: authenticated
-- Migrations that create or patch it:
--   20270107090000_journal_sharing.sql
--   20270221125000_a02_family_space.sql

CREATE OR REPLACE FUNCTION private.journal_shared_with_me(p_space uuid, p_user uuid, p_share text[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select ('family' = any (p_share) and private.shares_family(p_user, p_space))
      or ('buddy' = any (p_share) and private.is_current_buddy(p_space, p_user))
      or ('mentor' = any (p_share) and private.is_current_mentor(p_space, p_user))
$function$;
