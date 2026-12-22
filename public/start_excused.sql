-- public.start_excused(p_back_on date)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221890000_excused_periods.sql
--   20270221930000_excused_overlap.sql

CREATE OR REPLACE FUNCTION public.start_excused(p_back_on date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_today date;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if (select gender from public.profiles where id = v_user) is distinct from 'sister' then
    raise exception 'sisters_only' using errcode = '42501';
  end if;
  v_today := private.member_today(v_user);
  if p_back_on is null or p_back_on <= v_today or p_back_on > v_today + 15 then
    raise exception 'bad_back_date' using errcode = '22023';
  end if;
  -- EXCUSED-OVERLAP: one start or end at a time per account, so the check below sees every other one.
  perform private.lock_excused(v_user);
  if private.is_excused(v_user, v_today) then
    raise exception 'already_excused' using errcode = 'P0001';
  end if;
  begin
    insert into public.excused_periods (user_id, starts_on, ends_on) values (v_user, v_today, p_back_on);
  exception when exclusion_violation then
    -- A period that starts later than her today (she moved to a zone where it's still the day before).
    raise exception 'already_excused' using errcode = 'P0001';
  end;
  return jsonb_build_object('ends_on', p_back_on);
end;
$function$;
