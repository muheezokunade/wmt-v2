-- public.remove_free_day(p_space uuid, p_day date)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261212090000_free_days_time_zone.sql
--   20270222800000_owner_only.sql

CREATE OR REPLACE FUNCTION public.remove_free_day(p_space uuid, p_day date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.has_role(p_space, '{owner}') then /* OWNER-ONLY */ raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_day <= private.space_today(p_space) then raise exception 'day_passed' using errcode = 'P0001'; end if;
  delete from public.free_days where space_id = p_space and day = p_day;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'free_day.removed', 'free_days', null, jsonb_build_object('day', p_day));
end;
$function$;
