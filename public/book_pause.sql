-- public.book_pause(p_space uuid, p_start date, p_days integer)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20261216090000_grace.sql

CREATE OR REPLACE FUNCTION public.book_pause(p_space uuid, p_start date, p_days integer)
 RETURNS date
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null or not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_days not between 7 and 30 then raise exception 'seven_to_thirty' using errcode = 'P0001'; end if;
  if p_start <= private.member_date(p_space, v_user) then raise exception 'book_ahead' using errcode = 'P0001'; end if;
  if exists (select 1 from private.overdue_items(p_space, v_user, private.rules_now())) then
    raise exception 'something_overdue' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.pauses where space_id = p_space and user_id = v_user and cancelled_at is null
              and start_day > p_start - interval '6 months') then
    raise exception 'once_in_six_months' using errcode = 'P0001';
  end if;
  insert into public.pauses (space_id, user_id, start_day, end_day) values (p_space, v_user, p_start, p_start + p_days - 1);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_user, 'pause.booked', 'pauses', v_user, jsonb_build_object('start', p_start, 'days', p_days));
  return p_start + p_days - 1;
end;
$function$;
