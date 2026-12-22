-- public.set_learn_schedule(p_course uuid, p_frequency integer, p_weekdays integer[], p_target_minutes integer, p_due_time time without time zone)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261231090000_learn.sql

CREATE OR REPLACE FUNCTION public.set_learn_schedule(p_course uuid, p_frequency integer, p_weekdays integer[], p_target_minutes integer, p_due_time time without time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.save_learn_schedule(private.require_own_course(p_course), p_frequency, p_weekdays, p_target_minutes, p_due_time);
end;
$function$;
