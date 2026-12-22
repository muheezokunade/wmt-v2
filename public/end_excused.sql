-- public.end_excused()
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221890000_excused_periods.sql
--   20270221930000_excused_overlap.sql

CREATE OR REPLACE FUNCTION public.end_excused()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_today date;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  perform private.lock_excused(v_user);
  v_today := private.member_today(v_user);
  -- From today her actions count again. A period that started today ends without a day.
  delete from public.excused_periods
   where user_id = v_user and starts_on = v_today and ended_early_on is null;
  update public.excused_periods set ended_early_on = v_today
   where user_id = v_user and starts_on < v_today and v_today < ends_on and ended_early_on is null;
end;
$function$;
