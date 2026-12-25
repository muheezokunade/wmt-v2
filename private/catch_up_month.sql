-- private.catch_up_month(p_space uuid, p_user uuid, p_now timestamp with time zone)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222560000_goals_catch_up.sql

CREATE OR REPLACE FUNCTION private.catch_up_month(p_space uuid, p_user uuid, p_now timestamp with time zone)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_today date := (p_now at time zone private.profile_time_zone(p_user))::date;
  v_month date := date_trunc('month', v_today)::date;
begin
  if v_month < date '2027-01-01' or date_trunc('month', v_today + 1)::date <> v_month    -- the last day: next month's turn
     or exists (select 1 from private.month_plans where space_id = p_space and user_id = p_user and month = v_month)
     or exists (select 1 from public.goals where space_id = p_space and owner_id = p_user and month = v_month) then
    return 0;
  end if;
  if private.carry_goals(p_space, p_user, (v_month - interval '1 month')::date, v_month, v_today + 1) = 0 then return 0; end if;
  if not private.counts_on(p_space, p_user, v_today + 1) then return 0; end if;
  perform private.queue_notification(p_space, p_user, 'system',
    'Your goals carry on into ' || to_char(v_month, 'FMMonth'),
    'Their actions start tomorrow, ' || to_char(v_today + 1, 'Dy FMDD Mon') || '.',
    '/goals', 'month-plan:' || v_month, false);
  return 1;
end $function$;
