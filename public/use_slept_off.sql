-- public.use_slept_off(p_space uuid, p_day date)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221440000_d21_slept_off.sql
--   20270221450000_d05c_whatsapp.sql
--   20270221456000_d21b_slept_off_above_80.sql

CREATE OR REPLACE FUNCTION public.use_slept_off(p_space uuid, p_day date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  v_today date;
  v_open_until timestamptz;
  v_result public.day_results;
  v_use public.slept_off_uses;
  v_buddy uuid;
  v_name text;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not coalesce((select slept_off from public.space_settings where space_id = p_space), false) then
    raise exception 'slept_off_off' using errcode = 'P0001';
  end if;

  perform private.lock_member_day(p_space, v_user, p_day);
  select * into v_result from public.day_results where space_id = p_space and user_id = v_user and day = p_day;
  if v_result.day is null or v_result.status <> 'missed' then
    raise exception 'not_missed' using errcode = 'P0001';
  end if;
  if v_result.blocked then
    raise exception 'day_blocked' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.pardon_requests where space_id = p_space and member_id = v_user and day = p_day and status = 'open') then
    raise exception 'pardon_open' using errcode = 'P0001';
  end if;

  -- The day stays open until the member's next cutoff after now, and at least an hour.
  v_today := private.member_date(p_space, v_user);
  v_open_until := private.lock_at(p_space, v_user, v_today - 1);
  if v_open_until <= v_now then v_open_until := private.lock_at(p_space, v_user, v_today); end if;
  if v_open_until <= v_now then v_open_until := private.lock_at(p_space, v_user, v_today + 1); end if;
  v_open_until := greatest(v_open_until, v_now + interval '1 hour');

  begin
    insert into public.slept_off_uses (space_id, user_id, day, month, used_at, open_until)
    values (p_space, v_user, p_day, date_trunc('month', v_today)::date, v_now, v_open_until)
    returning * into v_use;
  exception when unique_violation then
    raise exception 'slept_off_used' using errcode = 'P0001';
  end;

  -- D-21b: using the voucher voids nothing by itself. The day's items stay as they are while it is open
  -- (they don't block ticking, see overdue_items), and are voided only if the day ends above the standard.

  v_buddy := private.current_buddy(p_space, v_user);
  select coalesce(first_name, 'Your buddy') into v_name from public.profiles where id = v_user;
  perform private.queue_notification(p_space, v_buddy, 'system',
    left(coalesce(v_name, 'Your buddy') || ' used their I slept off', 80),
    left(coalesce(v_name, 'Your buddy') || ' used their I slept off for ' || to_char(p_day, 'FMDay FMDD FMMonth') || '.', 200),
    '/today', 'slept_off:' || v_use.id);

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_user, 'slept_off.used', 'slept_off_uses', v_use.id,
          jsonb_build_object('day', p_day, 'month', v_use.month, 'open_until', v_open_until));

  return jsonb_build_object('day', p_day, 'used_at', v_use.used_at, 'open_until', v_open_until);
end;
$function$;
