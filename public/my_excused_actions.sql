-- public.my_excused_actions()
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221895000_excused_private.sql
--   20270222360000_excused_moved_actions.sql

CREATE OR REPLACE FUNCTION public.my_excused_actions()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select t.id from public.tasks t
    left join public.goals g on g.id = t.goal_id
   where t.owner_id = private.current_user_id() and t.excused
     and (t.effective_to is null
          or (g.id is not null and t.effective_to >= (g.month + interval '1 month - 1 day')::date))
$function$;
