-- public.learn_plan(p_course uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261231090000_learn.sql

CREATE OR REPLACE FUNCTION public.learn_plan(p_course uuid)
 RETURNS TABLE(day date, target_minutes integer, minutes integer, status text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c public.learn_courses := private.require_own_course(p_course);
  v_now timestamptz := private.rules_now();
  v_tz text := private.member_time_zone(c.space_id, c.user_id);
  v_today date := (v_now at time zone v_tz)::date;
begin
  return query
  with dates as (
    select (v_today + n) as d from generate_series(-7, 21) n
    where v_today + n >= c.starts_on
  ), plan as (
    select d, s.target_minutes as target, coalesce(l.minutes, 0) as logged,
           coalesce(extract(isodow from d)::integer = any(s.weekdays), false) as scheduled,
           (d + s.due_time) at time zone v_tz as due_at,
           exists (select 1 from public.leave_days ld
                   where ld.space_id = c.space_id and ld.user_id = c.user_id and ld.day = d)
           or exists (select 1 from public.learn_breaks b
                      where b.course_id = c.id and d between b.starts_on and b.ends_on) as excused
    from dates
    left join lateral (
      select ls.weekdays, ls.target_minutes, ls.due_time from public.learn_schedules ls
      where ls.course_id = c.id and ls.effective_on <= d order by ls.effective_on desc limit 1
    ) s on true
    left join public.learn_study_days l on l.course_id = c.id and l.study_on = d
  )
  select d, case when scheduled then target else 0 end, logged,
    case when not scheduled then 'voluntary'
         when excused then 'excused'
         when logged * 100 >= target * 80 then 'met'
         when v_now >= due_at then 'below_standard'
         else 'planned' end
  from plan where scheduled or logged > 0 order by d;
end;
$function$;
