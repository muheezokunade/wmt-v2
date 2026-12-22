-- public.my_excused_actions()
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221895000_excused_private.sql

CREATE OR REPLACE FUNCTION public.my_excused_actions()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select t.id from public.tasks t
   where t.owner_id = private.current_user_id() and t.excused and t.effective_to is null
$function$;
