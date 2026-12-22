-- public.add_learn_milestone(p_course uuid, p_title text, p_due_on date)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261231090000_learn.sql

CREATE OR REPLACE FUNCTION public.add_learn_milestone(p_course uuid, p_title text, p_due_on date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.learn_courses := private.require_own_course(p_course);
begin
  if p_due_on <= (private.rules_now() at time zone private.member_time_zone(c.space_id, c.user_id))::date then
    raise exception 'milestone_date_passed' using errcode = '22023';
  end if;
  insert into public.learn_milestones (course_id, space_id, user_id, title, due_on)
  values (c.id, c.space_id, c.user_id, btrim(p_title), p_due_on);
end;
$function$;
