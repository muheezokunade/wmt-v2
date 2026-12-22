-- private.mark_day_lock()
-- Can run it: only other database functions
-- Trigger: day_results_mark_lock on day_results
-- Migrations that create or patch it:
--   20270221454000_aud01_backdated_ticks.sql

CREATE OR REPLACE FUNCTION private.mark_day_lock()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  insert into private.day_lock_marks (space_id, user_id, day, lock_at)
  values (new.space_id, new.user_id, new.day, private.lock_at(new.space_id, new.user_id, new.day))
  on conflict do nothing;
  return null;
end;
$function$;
