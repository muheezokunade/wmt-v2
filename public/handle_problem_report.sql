-- public.handle_problem_report(p_id uuid, p_handled boolean)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221096000_problem_reports.sql

CREATE OR REPLACE FUNCTION public.handle_problem_report(p_id uuid, p_handled boolean DEFAULT true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  r public.problem_reports;
begin
  select * into r from public.problem_reports where id = p_id for update;
  if r.id is null or not private.has_role(r.space_id, '{owner,admin}') then
    raise exception 'only the Space owner and admins can do this' using errcode = '42501';
  end if;
  update public.problem_reports
     set handled_at = case when p_handled then coalesce(handled_at, private.rules_now()) end,
         handled_by = case when p_handled then coalesce(handled_by, v_user) end
   where id = p_id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (r.space_id, v_user, case when p_handled then 'problem_report.handled' else 'problem_report.reopened' end,
          'problem_reports', r.id, '{}'::jsonb);
end;
$function$;
