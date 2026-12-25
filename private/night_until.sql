-- private.night_until(p_space uuid, p_user uuid, p_at timestamp with time zone)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222600000_ticks_while_checked.sql

CREATE OR REPLACE FUNCTION private.night_until(p_space uuid, p_user uuid, p_at timestamp with time zone)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_tz text := private.member_time_zone(p_space, p_user);
  v_local timestamp := p_at at time zone v_tz;
  v_due time := coalesce((select miss_notes_due_time from public.space_settings where space_id = p_space), time '09:00');
begin
  if v_local::time < v_due then return (v_local::date + v_due) at time zone v_tz; end if;
  if p_at >= private.lock_at(p_space, p_user, v_local::date) - interval '2 hours' then return ((v_local::date + 1) + v_due) at time zone v_tz; end if;
  return null;
end $function$;
