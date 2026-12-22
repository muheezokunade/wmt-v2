-- public.create_learn_course(p_space uuid, p_title text, p_provider text, p_starts_on date, p_frequency integer, p_weekdays integer[], p_target_minutes integer, p_due_time time without time zone, p_lessons jsonb)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261231090000_learn.sql

CREATE OR REPLACE FUNCTION public.create_learn_course(p_space uuid, p_title text, p_provider text, p_starts_on date, p_frequency integer, p_weekdays integer[], p_target_minutes integer, p_due_time time without time zone, p_lessons jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.learn_courses;
begin
  if not private.can_use_learn(p_space) then raise exception 'course_not_available' using errcode = '42501'; end if;
  if jsonb_typeof(p_lessons) is distinct from 'array' then
    raise exception 'add_course_lessons' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lessons) not between 1 and 200 or exists (
    select 1 from jsonb_array_elements(p_lessons) lesson
    where (lesson->>'study_on')::date < p_starts_on
  ) then raise exception 'invalid_course_lessons' using errcode = '22023'; end if;

  insert into public.learn_courses (space_id, user_id, title, provider, starts_on)
  values (p_space, private.current_user_id(), btrim(p_title), btrim(coalesce(p_provider, '')), p_starts_on)
  returning * into c;
  perform private.save_learn_schedule(c, p_frequency, p_weekdays, p_target_minutes, p_due_time);
  insert into public.learn_lessons (course_id, space_id, user_id, position, title, study_on)
  select c.id, c.space_id, c.user_id, l.position, btrim(l.lesson->>'title'), (l.lesson->>'study_on')::date
  from jsonb_array_elements(p_lessons) with ordinality l(lesson, position);
  return c.id;
end;
$function$;
