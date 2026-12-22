-- private.tasks_excused_check()
-- Can run it: only other database functions
-- Trigger: tasks_excused_check on tasks
-- Migrations that create or patch it:
--   20270221890000_excused_periods.sql

CREATE OR REPLACE FUNCTION private.tasks_excused_check()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.excused then
    if new.builtin is not null then
      raise exception 'excused_builtin' using errcode = '22023';
    end if;
    if (select gender from public.profiles where id = new.owner_id) is distinct from 'sister' then
      raise exception 'excused_sisters_only' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$function$;
