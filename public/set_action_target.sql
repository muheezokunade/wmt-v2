-- public.set_action_target(p_task uuid, p_target text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221810000_goal_ref_action_target.sql

CREATE OR REPLACE FUNCTION public.set_action_target(p_task uuid, p_target text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_task public.tasks;
  v_today date;
  v_target text := private.action_target(p_target);
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select * into v_task from public.tasks where id = p_task and owner_id = v_user and builtin is null;
  v_today := private.member_today(v_user);
  if v_task.id is null or coalesce(v_task.effective_to, v_today) < v_today then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  update public.tasks
     set target = v_target
   where owner_id = v_user
     and series_id = v_task.series_id
     and builtin is null
     and coalesce(effective_to, v_today) >= v_today;
  return v_target;
end;
$function$;
