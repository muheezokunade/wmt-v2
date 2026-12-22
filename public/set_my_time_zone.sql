-- public.set_my_time_zone(p_time_zone text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261212090000_free_days_time_zone.sql
--   20270220102000_zone_change_cancel.sql

CREATE OR REPLACE FUNCTION public.set_my_time_zone(p_time_zone text)
 RETURNS date
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_now_zone text := private.profile_time_zone(v_user);
  v_from date;
  v_last timestamptz;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_time_zone is null or not private.is_valid_time_zone(p_time_zone) then
    raise exception 'invalid_time_zone' using errcode = '22023';
  end if;
  if p_time_zone = v_now_zone then
    -- Back to the zone in force: drop any change still waiting. Allowed at any time (audit, 6 Dec: the
    -- 30-day rule ran first, so a member couldn't undo a mistaken change), and it is in the audit log.
    -- The 30 days still run from the change they cancelled.
    if exists (select 1 from public.profiles where id = v_user and time_zone_next is not null) then
      update public.profiles set time_zone_next = null, time_zone_from = null where id = v_user;
      insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
      values (null, v_user, 'profile.time_zone_change_cancelled', 'profiles', v_user, jsonb_build_object('stays', v_now_zone));
    end if;
    return null;
  end if;
  select time_zone_changed_at into v_last from public.profiles where id = v_user;
  if v_last is not null and v_last > private.rules_now() - interval '30 days' then
    raise exception 'too_soon' using errcode = 'P0001';
  end if;
  v_from := (private.rules_now() at time zone v_now_zone)::date + 1;
  update public.profiles
     set time_zone = v_now_zone, time_zone_next = p_time_zone, time_zone_from = v_from,
         time_zone_changed_at = private.rules_now()
   where id = v_user;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (null, v_user, 'profile.time_zone_changed', 'profiles', v_user,
          jsonb_build_object('from', v_now_zone, 'to', p_time_zone, 'starts', v_from));
  return v_from;
end;
$function$;
