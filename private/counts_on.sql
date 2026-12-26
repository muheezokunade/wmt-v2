-- private.counts_on(p_space uuid, p_user uuid, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222167000_rules_first.sql
--   20270222890000_first_day.sql

CREATE OR REPLACE FUNCTION private.counts_on(p_space uuid, p_user uuid, p_day date)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select not exists (
    select 1 from private.rules_first r
     where r.space_id = p_space and r.user_id = p_user
       and ((p_day >= r.since and p_day < coalesce(r.first_day, 'infinity')) or p_day < r.counts_from)
       and not exists (select 1 from public.onboarding o
                        where o.space_id = p_space and o.user_id = p_user and o.from_old_app))
$function$;
