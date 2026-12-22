-- private.task_copy(p_task tasks, p_goal uuid, p_from date, p_changes jsonb)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221920000_keep_excused.sql

CREATE OR REPLACE FUNCTION private.task_copy(p_task tasks, p_goal uuid, p_from date, p_changes jsonb DEFAULT '{}'::jsonb)
 RETURNS tasks
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select r from jsonb_populate_record(p_task, jsonb_build_object(
      'id', gen_random_uuid(), 'goal_id', p_goal, 'effective_from', p_from, 'effective_to', null, 'created_at', now(),
      -- The mark is a sister's only (tasks_excused_check refuses it otherwise): a profile corrected to brother
      -- since leaves it behind instead of stopping the copy.
      'excused', p_task.excused and exists (
        select 1 from public.profiles p where p.id = p_task.owner_id and p.gender = 'sister'))
    || p_changes) r
$function$;
