-- public.set_learn_lesson(p_course uuid, p_lesson uuid, p_done boolean)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261231090000_learn.sql

CREATE OR REPLACE FUNCTION public.set_learn_lesson(p_course uuid, p_lesson uuid, p_done boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.learn_courses := private.require_own_course(p_course);
begin
  update public.learn_lessons
     set completed_at = case when p_done then coalesce(completed_at, private.rules_now()) end
   where course_id = c.id and id = p_lesson;
  if not found then raise exception 'lesson_not_available' using errcode = '42501'; end if;
end;
$function$;
