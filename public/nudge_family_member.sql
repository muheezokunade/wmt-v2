-- public.nudge_family_member(p_space uuid, p_member uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261223090000_family_thread.sql
--   20270221125000_a02_family_space.sql
--   20270221720000_notif_123.sql
--   20270221880000_family_pct.sql
--   20270222170000_family_must_left.sql
--   20270222920000_solo.sql

CREATE OR REPLACE FUNCTION public.nudge_family_member(p_space uuid, p_member uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  v_family uuid;
  v_today date;
  v_quiet boolean;
  v_id uuid;
  v_name text;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_member = v_user or not (private.shares_family(p_member, p_space) or private.is_current_buddy(p_space, p_member)) then raise exception 'not_in_your_family' using errcode = 'P0001'; end if;
  -- SOLO: the family only when they share it; a buddy outside it is stored without one.
  v_family := case when private.shares_family(p_member, p_space) then private.current_family(v_user, p_space) end;
  v_today := private.member_date(p_space, v_user);
  if exists (select 1 from public.family_nudges where from_id = v_user and to_id = p_member and created_at > v_now - interval '2 hours') then
    return 'too_soon';
  end if;
  if (select count(*) from public.family_nudges where from_id = v_user and to_id = p_member
        and (created_at at time zone private.member_time_zone(p_space, v_user))::date = v_today) >= 3 then
    return 'limit';
  end if;
  v_quiet := (private.family_sees_day(p_member, p_space) or private.buddy_sees_day(p_member, p_space)) and private.quiet_days(p_space, p_member) >= 2;
  insert into public.family_nudges (space_id, family_id, from_id, to_id, quiet, created_at)
  values (p_space, v_family, v_user, p_member, v_quiet, v_now)
  returning id into v_id;
  select first_name into v_name from public.profiles where id = v_user;
  perform private.queue_notification(p_space, p_member, 'system', case when v_family is null then 'Your buddy is checking on you' else 'Your family nudged you' end,
    left(format(case when (private.family_sees_day(p_member, p_space) or private.buddy_sees_day(p_member, p_space)) and private.family_must_left(p_space, p_member) > 0
                       then '%s is checking on you. You have a MUST action left today.'
                       else '%s is checking on you. Open your day and tick one thing.' end, coalesce(v_name, 'Someone')), 200),
    '/today', 'nudge:' || v_user || ':' || v_today, false, 'buddy');
  if v_quiet then
    -- Checking on a quiet family member: 10 XP, once a day per member (C10).
    insert into public.xp_ledger (space_id, user_id, amount, reason, key)
    values (p_space, v_user, 10, 'quiet_check', format('quiet-check:%s:%s', p_member, v_today))
    on conflict do nothing;
  end if;
  return 'sent';
end;
$function$;
