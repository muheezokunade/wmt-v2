-- public.log_learn_study(p_course uuid, p_day date, p_minutes integer)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261231090000_learn.sql

CREATE OR REPLACE FUNCTION public.log_learn_study(p_course uuid, p_day date, p_minutes integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c public.learn_courses := private.require_own_course(p_course);
  v_today date := (private.rules_now() at time zone private.member_time_zone(c.space_id, c.user_id))::date;
begin
  if p_day is null or p_day not between greatest(c.starts_on, v_today - 7) and v_today then
    raise exception 'study_date_outside_window' using errcode = '22023';
  end if;
  insert into public.learn_study_days (course_id, space_id, user_id, study_on, minutes)
  values (c.id, c.space_id, c.user_id, p_day, p_minutes)
  on conflict (course_id, study_on) do update set minutes = excluded.minutes;
end;
$function$;
