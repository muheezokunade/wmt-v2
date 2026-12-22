-- private.goal_change_starts(p_month date, p_goal uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261206090000_goals.sql

CREATE OR REPLACE FUNCTION private.goal_change_starts(p_month date, p_goal uuid DEFAULT NULL::uuid)
 RETURNS date
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
begin
  -- Adding: any time, from the next day (DEC-29).
  if p_goal is null then
    return greatest(private.member_today(v_user) + 1, p_month);
  end if;
  -- Changing or dropping: only in the month-end window; it starts on the 1st (last day: the
  -- next day; the 1st: that day).
  if private.goal_window_open(p_month, v_user) then
    return p_month;
  end if;
  raise exception 'edit_window_closed';
end;
$function$;
