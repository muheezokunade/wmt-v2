-- public.admin_day_pcts(p_space uuid, p_members uuid[], p_days date[])
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222997500_prayers_apart.sql

CREATE OR REPLACE FUNCTION public.admin_day_pcts(p_space uuid, p_members uuid[], p_days date[])
 RETURNS TABLE(user_id uuid, day date, pct smallint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.require_admin(p_space);
  return query
  select r.user_id, r.day, case when private.compulsory_left(r) then null else r.pct end
    from public.day_results r
   where r.space_id = p_space and r.user_id = any (p_members) and r.day = any (p_days);
end;
$function$;
