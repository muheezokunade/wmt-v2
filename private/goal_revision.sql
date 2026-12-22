-- private.goal_revision()
-- Can run it: only other database functions
-- Trigger: goals_revision on goals
-- Migrations that create or patch it:
--   20261206090000_goals.sql

CREATE OR REPLACE FUNCTION private.goal_revision()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if (to_jsonb(old) - 'updated_at') is distinct from (to_jsonb(new) - 'updated_at') then
    insert into public.goal_revisions (space_id, goal_id, changed_by, snapshot)
    values (old.space_id, old.id, private.current_user_id(), to_jsonb(old));
  end if;
  return new;
end;
$function$;
