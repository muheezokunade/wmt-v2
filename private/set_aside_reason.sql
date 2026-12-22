-- private.set_aside_reason(p_space uuid, p_user uuid, p_series uuid, p_excused boolean, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221900000_pause_requests.sql

CREATE OR REPLACE FUNCTION private.set_aside_reason(p_space uuid, p_user uuid, p_series uuid, p_excused boolean, p_day date)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case
           when p_excused and private.is_excused(p_user, p_day) then 'excused'
           when private.action_paused(p_space, p_user, p_series, p_day) then 'paused'
         end
$function$;
