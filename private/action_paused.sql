-- private.action_paused(p_space uuid, p_user uuid, p_series uuid, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221900000_pause_requests.sql
--   20270222897000_pause_prayers.sql

CREATE OR REPLACE FUNCTION private.action_paused(p_space uuid, p_user uuid, p_series uuid, p_day date)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case
           when not exists (select 1 from public.pause_requests r
                             where r.space_id = p_space and r.user_id = p_user and r.status = 'approved' and not r.all_actions
                               and p_day between r.effective_from and r.end_day) then false
           when exists (select 1 from public.pause_requests r
                         where r.space_id = p_space and r.user_id = p_user and r.status = 'approved' and not r.all_actions
                           and p_day between r.effective_from and r.end_day and p_series = any (r.series_ids)) then true
           -- PAUSE-PRAYERS
           when not exists (select 1 from public.tasks t
                             where t.series_id = p_series and t.space_id = p_space and t.owner_id = p_user
                               and t.builtin in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha')) then false
           else private.prayers_paused(p_space, p_user, p_day)
         end
$function$;
