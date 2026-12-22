-- public.my_gratitude_streak(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270107090000_journal_sharing.sql

CREATE OR REPLACE FUNCTION public.my_gratitude_streak(p_space uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case when private.is_member(p_space) then private.gratitude_streak(p_space, private.current_user_id()) end
$function$;
