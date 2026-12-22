-- private.task_amount()
-- Can run it: only other database functions
-- Trigger: tasks_amount on tasks
-- Migrations that create or patch it:
--   20270111090000_action_amounts.sql

CREATE OR REPLACE FUNCTION private.task_amount()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.amount is null then
    new.amount := coalesce((select t.amount from public.tasks t
                             where t.series_id = new.series_id and t.owner_id = new.owner_id and t.id <> new.id
                             order by t.effective_from desc limit 1), 1);
  end if;
  return new;
end;
$function$;
