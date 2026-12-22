-- private.community_allowed(p_space uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270127092000_community_feed.sql

CREATE OR REPLACE FUNCTION private.community_allowed(p_space uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.is_member(p_space) and exists (select 1 from public.space_settings where space_id=p_space and module_community)
$function$;
