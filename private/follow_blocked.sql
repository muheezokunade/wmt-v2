-- private.follow_blocked(p_space uuid, p_blocked jsonb, p_reason text, p_by uuid, p_batch uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222895000_sync_later.sql

CREATE OR REPLACE FUNCTION private.follow_blocked(p_space uuid, p_blocked jsonb, p_reason text, p_by uuid, p_batch uuid)
 RETURNS date[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_next record;
  v_kept date[] := '{}';
begin
  for v_next in select (x ->> 'user')::uuid as user_id, (x ->> 'day')::date as day from jsonb_array_elements(p_blocked) x loop
    -- Already undone on the way here, still blocked by something else, or with the pardon panel: left alone.
    continue when not exists (select 1 from public.day_results where space_id = p_space and user_id = v_next.user_id and day = v_next.day and status = 'missed')
      or exists (select 1 from private.overdue_items(p_space, v_next.user_id, private.lock_at(p_space, v_next.user_id, v_next.day)))
      or exists (select 1 from public.pardon_requests where space_id = p_space and member_id = v_next.user_id and day = v_next.day and status = 'open');
    if v_next.user_id = p_by then
      v_kept := v_kept || v_next.day;                        -- nobody undoes their own, not even this way
    else
      v_kept := v_kept || private.undo_day(p_space, v_next.user_id, v_next.day, p_reason, p_by, p_batch, true);
    end if;
  end loop;
  return v_kept;
end;
$function$;
