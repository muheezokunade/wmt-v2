-- private.taraweeh_never_must()
-- Can run it: only other database functions
-- Trigger: tasks_taraweeh_never_must on tasks
-- Migrations that create or patch it:
--   20270128094000_jumuah_taraweeh.sql

CREATE OR REPLACE FUNCTION private.taraweeh_never_must()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.builtin = 'taraweeh' then new.must := false; end if;
  return new;
end;
$function$;
