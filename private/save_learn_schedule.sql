-- private.save_learn_schedule(c learn_courses, p_frequency integer, p_weekdays integer[], p_target_minutes integer, p_due_time time without time zone)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261231090000_learn.sql

CREATE OR REPLACE FUNCTION private.save_learn_schedule(c learn_courses, p_frequency integer, p_weekdays integer[], p_target_minutes integer, p_due_time time without time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_today date := (private.rules_now() at time zone private.member_time_zone(c.space_id, c.user_id))::date;
begin
  if p_frequency is null or p_frequency not between 1 and 7
     or array_ndims(p_weekdays) is distinct from 1
     or cardinality(p_weekdays) is distinct from p_frequency
     or (select count(distinct d) from unnest(p_weekdays) d where d between 1 and 7) <> p_frequency then
    raise exception 'choose_matching_study_days' using errcode = '22023';
  end if;
  insert into public.learn_schedules (course_id, space_id, user_id, effective_on, frequency, weekdays, target_minutes, due_time)
  values (c.id, c.space_id, c.user_id,
    case when exists (select 1 from public.learn_schedules where course_id = c.id)
      then v_today else least(c.starts_on, v_today) end,
    p_frequency, p_weekdays, p_target_minutes, p_due_time)
  on conflict (course_id, effective_on) do update
    set frequency = excluded.frequency, weekdays = excluded.weekdays,
        target_minutes = excluded.target_minutes, due_time = excluded.due_time;
end;
$function$;
