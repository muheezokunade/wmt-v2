-- public.add_free_day(p_space uuid, p_day date, p_reason text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261212090000_free_days_time_zone.sql
--   20270220104000_free_day_reclose.sql
--   20270222800000_owner_only.sql

CREATE OR REPLACE FUNCTION public.add_free_day(p_space uuid, p_day date, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.has_role(p_space, '{owner}') then /* OWNER-ONLY */ raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_day < private.space_today(p_space) then raise exception 'day_passed' using errcode = 'P0001'; end if;
  if p_reason is null or char_length(btrim(p_reason)) < 2 then raise exception 'reason_needed' using errcode = 'P0001'; end if;
  insert into public.free_days (space_id, day, reason, created_by)
  values (p_space, p_day, btrim(p_reason), private.current_user_id());
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'free_day.added', 'free_days', null,
          jsonb_build_object('day', p_day, 'reason', btrim(p_reason)));
  -- Audit (6 Dec): members ahead of the Space's clock may have closed this day already (as missed, with
  -- items owed). Close it again for them: it becomes free, and the day engine voids those items.
  perform private.close_member_day(p_space, r.user_id, p_day)
     from public.day_results r where r.space_id = p_space and r.day = p_day and r.status <> 'free';
exception when unique_violation then
  raise exception 'already_free' using errcode = 'P0001';
end;
$function$;
