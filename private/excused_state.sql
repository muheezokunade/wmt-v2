-- private.excused_state(p_user uuid, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221890000_excused_periods.sql

CREATE OR REPLACE FUNCTION private.excused_state(p_user uuid, p_day date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('ends_on', coalesce(e.ended_early_on, e.ends_on))
    from public.excused_periods e
   where e.user_id = p_user and e.starts_on <= p_day and p_day < coalesce(e.ended_early_on, e.ends_on)
   order by e.starts_on desc
   limit 1
$function$;
