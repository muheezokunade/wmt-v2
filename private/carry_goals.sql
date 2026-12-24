-- private.carry_goals(p_space uuid, p_user uuid, p_from date, p_month date, p_start date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222420000_goals_carry_on.sql

CREATE OR REPLACE FUNCTION private.carry_goals(p_space uuid, p_user uuid, p_from date, p_month date, p_start date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_last date := (p_from + interval '1 month')::date - 1;
  v_old public.goals%rowtype;
  v_new uuid;
  v_count integer := 0;
begin
  if not private.goals_carry_for(p_space, p_user, p_month) then return 0; end if;
  -- One at a time: the job, and the member confirming the same month.
  perform pg_advisory_xact_lock(hashtextextended('month-plan:' || p_space || ':' || p_user || ':' || p_month, 0));
  if exists (select 1 from private.month_plans where space_id = p_space and user_id = p_user and month = p_month and planned_at is not null) then
    return 0;
  end if;
  for v_old in select * from public.goals g
                where g.space_id = p_space and g.owner_id = p_user and g.month = p_from and g.dropped_from is null
                  and not exists (select 1 from public.goals n
                                   where n.space_id = p_space and n.owner_id = p_user and n.month = p_month
                                     and (n.kept_from = g.id
                                          or (n.kept_from is null and n.dropped_from is null and lower(btrim(n.title)) = lower(btrim(g.title)))))
                order by g.position, g.created_at
  loop
    insert into public.goals (space_id, owner_id, month, pillar, title, why, target_value, target_unit, position, kept_from)
    values (p_space, p_user, p_month, v_old.pillar, regexp_replace(v_old.title, '^(Faith|Health|Learning|Work) \(moved from old app\)$', '\1'),
            v_old.why, v_old.target_value, v_old.target_unit, v_old.position, v_old.id)
    returning id into v_new;
    insert into public.tasks
    select c.* from public.tasks t cross join lateral private.task_copy(t, v_new, p_start) c
     where t.goal_id = v_old.id and (t.effective_to is null or t.effective_to >= v_last)
       -- A goal added on the month's last day has actions that start on the 1st (DEC-29): they come too. Of an action changed
       -- that day, only the newest version does.
       and t.effective_from <= v_last + 1
       and not exists (select 1 from public.tasks n where n.goal_id = t.goal_id and n.series_id = t.series_id
                         and n.effective_from > t.effective_from and n.effective_from <= v_last + 1)
       -- An action whose removal an admin approved from the 1st doesn't come back. Only the request tells it apart: every
       -- moved member's December action ends on the last day too.
       and not exists (select 1 from public.action_requests r where r.series_id = t.series_id and r.user_id = t.owner_id and r.space_id = t.space_id
                         and r.kind = 'delete' and r.status = 'approved' and r.effective_from = t.effective_to + 1);
    v_count := v_count + 1;
  end loop;
  if v_count > 0 then
    insert into private.month_plans (space_id, user_id, month, carried_at) values (p_space, p_user, p_month, private.rules_now())
    on conflict (space_id, user_id, month) do nothing;
  end if;
  return v_count;
end $function$;
