-- private.first_counted_day(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222890000_first_day.sql

CREATE OR REPLACE FUNCTION private.first_counted_day(p_space uuid, p_user uuid)
 RETURNS date
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select greatest(coalesce(r.first_day, private.member_date(p_space, p_user) + 1), r.counts_from)
    from private.rules_first r
   where r.space_id = p_space and r.user_id = p_user
     and not exists (select 1 from public.onboarding o
                      where o.space_id = p_space and o.user_id = p_user and o.from_old_app)
$function$;
