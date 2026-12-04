-- D-15 follow-up (issue #27, 3 Dec): goals all showed 0%. 07 C7: "each goal shows a ring in its
-- pillar colour with progress from its daily actions and a plain target". Progress counts each
-- ticked action as 1 toward the goal's target, as soon as it's ticked (not only after the day
-- closes), over every version of the goal's actions, for days in the goal's month.

create function public.my_goal_progress(p_space uuid, p_month date)
returns table (goal_id uuid, ticks integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;

  return query
    select g.id, count(d.task_id)::integer
      from public.goals g
      left join public.tasks t on t.goal_id = g.id
      left join public.task_days d on d.task_id = t.id and d.done
                                  and d.day >= g.month and d.day < (g.month + interval '1 month')::date
     where g.space_id = p_space and g.owner_id = v_user and g.month = date_trunc('month', p_month)::date
     group by g.id;
end;
$$;

revoke execute on function public.my_goal_progress(uuid, date) from public, anon;
grant execute on function public.my_goal_progress(uuid, date) to authenticated;
