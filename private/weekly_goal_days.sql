-- private.weekly_goal_days(p_space uuid, p_user uuid, p_week date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221560000_gwr_weekly_review.sql

CREATE OR REPLACE FUNCTION private.weekly_goal_days(p_space uuid, p_user uuid, p_week date)
 RETURNS TABLE(goal_id uuid, planned integer, done integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with days as (
    select d::date as day from generate_series(p_week, p_week + 6, interval '1 day') d
  ), counted as (
    -- Leave, free, pardoned and paused days aren't counted as planned.
    select day from days x
     where not exists (select 1 from public.day_results r where r.space_id = p_space and r.user_id = p_user and r.day = x.day
                         and r.status in ('leave', 'free', 'pardoned', 'paused'))
       and not exists (select 1 from public.leave_days l where l.space_id = p_space and l.user_id = p_user and l.day = x.day and l.status = 'booked')
       and not exists (select 1 from public.free_days f where f.space_id = p_space and f.day = x.day)
       and not exists (select 1 from public.pauses p where p.space_id = p_space and p.user_id = p_user and p.cancelled_at is null
                         and x.day between p.start_day and p.end_day)
  ), due as (
    select c.day, t.goal_id, bool_or(td.done is true) as done
      from counted c
     cross join lateral private.tasks_on(p_space, p_user, c.day) t
      left join public.task_days td on td.task_id = t.id and td.day = c.day and td.done
     where t.goal_id is not null
     group by c.day, t.goal_id
  )
  select goal_id, count(*)::integer, count(*) filter (where done)::integer from due group by goal_id
$function$;
