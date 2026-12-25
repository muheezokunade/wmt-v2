-- public.my_goal_progress(p_space uuid, p_month date)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270105090000_goal_progress.sql
--   20270111090000_action_amounts.sql
--   20270222690000_big_numbers.sql

CREATE OR REPLACE FUNCTION public.my_goal_progress(p_space uuid, p_month date)
 RETURNS TABLE(goal_id uuid, ticks integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;

  return query
    select g.id, least(coalesce(sum(t.amount) filter (where d.task_id is not null), 0), 2147483647)::integer
      from public.goals g
      left join public.tasks t on t.goal_id = g.id
      left join public.task_days d on d.task_id = t.id and d.done
                                  and d.day >= g.month and d.day < (g.month + interval '1 month')::date
     where g.space_id = p_space and g.owner_id = v_user and g.month = date_trunc('month', p_month)::date
     group by g.id;
end;
$function$;
