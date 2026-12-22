-- private.require_own_course(p_course uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261231090000_learn.sql

CREATE OR REPLACE FUNCTION private.require_own_course(p_course uuid)
 RETURNS learn_courses
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.learn_courses;
begin
  select * into c from public.learn_courses
    where id = p_course and user_id = private.current_user_id() and private.can_use_learn(space_id);
  if not found then raise exception 'course_not_available' using errcode = '42501'; end if;
  return c;
end;
$function$;
