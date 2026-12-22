-- private.action_paused(p_space uuid, p_user uuid, p_series uuid, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221900000_pause_requests.sql

CREATE OR REPLACE FUNCTION private.action_paused(p_space uuid, p_user uuid, p_series uuid, p_day date)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.pause_requests r
     where r.space_id = p_space and r.user_id = p_user and r.status = 'approved' and not r.all_actions
       and p_day between r.effective_from and r.end_day and p_series = any (r.series_ids))
$function$;
