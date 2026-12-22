-- public.learn_today(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261231090000_learn.sql

CREATE OR REPLACE FUNCTION public.learn_today(p_space uuid)
 RETURNS date
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.can_use_learn(p_space) then raise exception 'course_not_available' using errcode = '42501'; end if;
  return (private.rules_now() at time zone private.member_time_zone(p_space, private.current_user_id()))::date;
end;
$function$;
