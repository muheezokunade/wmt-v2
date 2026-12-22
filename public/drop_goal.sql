-- public.drop_goal(p_goal uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261206090000_goals.sql

CREATE OR REPLACE FUNCTION public.drop_goal(p_goal uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_month date;
  v_start date;
begin
  select month into v_month from public.goals where id = p_goal and owner_id = v_user and dropped_from is null;
  if v_month is null then raise exception 'goal_not_found'; end if;
  v_start := private.goal_change_starts(v_month, p_goal);
  update public.goals set dropped_from = v_start where id = p_goal;
  delete from public.tasks where goal_id = p_goal and owner_id = v_user and effective_from >= v_start;
  update public.tasks set effective_to = v_start - 1
   where goal_id = p_goal and owner_id = v_user and (effective_to is null or effective_to >= v_start);
end;
$function$;
