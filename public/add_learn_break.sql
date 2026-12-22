-- public.add_learn_break(p_course uuid, p_starts_on date, p_ends_on date)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261231090000_learn.sql

CREATE OR REPLACE FUNCTION public.add_learn_break(p_course uuid, p_starts_on date, p_ends_on date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.learn_courses := private.require_own_course(p_course);
begin
  if p_starts_on < (private.rules_now() at time zone private.member_time_zone(c.space_id, c.user_id))::date then
    raise exception 'break_date_passed' using errcode = '22023';
  end if;
  insert into public.learn_breaks (course_id, space_id, user_id, starts_on, ends_on)
  values (c.id, c.space_id, c.user_id, p_starts_on, p_ends_on) on conflict do nothing;
end;
$function$;
