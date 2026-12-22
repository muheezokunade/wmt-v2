-- public.slept_off_state(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221440000_d21_slept_off.sql

CREATE OR REPLACE FUNCTION public.slept_off_state(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  v_month date;
  v_use public.slept_off_uses;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  v_month := date_trunc('month', private.member_date(p_space, v_user))::date;
  select * into v_use from public.slept_off_uses where space_id = p_space and user_id = v_user and month = v_month;
  return jsonb_build_object(
    'enabled', coalesce((select slept_off from public.space_settings where space_id = p_space), false),
    'month', v_month,
    'available', v_use.id is null,
    'used', case when v_use.id is null then null else jsonb_build_object(
              'day', v_use.day, 'used_at', v_use.used_at, 'open_until', v_use.open_until,
              'open', v_now < v_use.open_until) end);
end;
$function$;
