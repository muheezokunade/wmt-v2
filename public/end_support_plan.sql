-- public.end_support_plan(p_plan uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261216090000_grace.sql

CREATE OR REPLACE FUNCTION public.end_support_plan(p_plan uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_space uuid := (select space_id from public.support_plans where id = p_plan);
begin
  if v_space is null or not private.has_role(v_space, '{owner,admin}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  update public.support_plans set ended_on = current_date where id = p_plan and ended_on is null;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_space, private.current_user_id(), 'support_plan.ended', 'support_plans', p_plan, '{}'::jsonb);
end;
$function$;
