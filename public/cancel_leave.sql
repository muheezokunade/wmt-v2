-- public.cancel_leave(p_space uuid, p_day date)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261216090000_grace.sql
--   20270222320000_move_leave_day.sql

CREATE OR REPLACE FUNCTION public.cancel_leave(p_space uuid, p_day date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_day <= private.member_date(p_space, v_user) then raise exception 'day_started' using errcode = 'P0001'; end if;
  update public.leave_days set status = 'cancelled', cancelled_at = now()
   where space_id = p_space and user_id = v_user and day = p_day and status = 'booked' and given is null;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
end;
$function$;
