-- private.leave_left(p_space uuid, p_user uuid, p_month date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261216090000_grace.sql
--   20270222320000_move_leave_day.sql

CREATE OR REPLACE FUNCTION private.leave_left(p_space uuid, p_user uuid, p_month date)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.space_settings;
  v_month date;
  v_balance integer := 0;
  v_carry integer := 0;
  v_used integer := 0;
begin
  select * into s from public.space_settings where space_id = p_space;
  select greatest(date '2026-07-01', date_trunc('month', min(created_at))::date) into v_month
    from public.memberships where space_id = p_space and user_id = p_user;
  if v_month is null or v_month > p_month then return 0; end if;
  loop
    v_balance := least(coalesce(s.leave_credits_max, 2), v_carry + coalesce(s.leave_credits_per_month, 1));
    select count(*) into v_used from public.leave_days
     where space_id = p_space and user_id = p_user and status = 'booked' and given is null
       and day >= v_month and day < (v_month + interval '1 month')::date;
    exit when v_month >= p_month;
    v_carry := least(1, greatest(0, v_balance - v_used));
    v_month := (v_month + interval '1 month')::date;
  end loop;
  return greatest(0, v_balance - v_used);
end;
$function$;
