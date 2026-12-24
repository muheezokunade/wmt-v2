-- private.exit_quote(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270131090000_cancel_membership.sql
--   20270221570000_plans01_long_plans.sql
--   20270222255000_free_days.sql
--   20270222280000_no_exit_charge.sql

CREATE OR REPLACE FUNCTION private.exit_quote(p_space uuid, p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.subscriptions;
  v_fee bigint;
  v_now timestamptz := private.rules_now();
  v_today date := private.member_date(p_space, p_user);
  v_tz text := private.member_time_zone(p_space, p_user);
  v_trial boolean;
  v_until timestamptz;
  v_days integer;
  v_months integer := 1;
begin
  select * into s from public.subscriptions
   where space_id = p_space and user_id = p_user and status not in ('cancelled', 'ended')
   order by created_at desc limit 1;
  if s.id is null then return null; end if;
  select amount_kobo, interval_months into v_fee, v_months from public.member_plans where id = s.plan_id;
  v_months := coalesce(v_months, 1);

  v_trial := s.status = 'trialing' or (s.trial_ends_at is not null and s.trial_ends_at > v_now and s.current_period_end is null);
  v_until := case when v_trial then greatest(coalesce(s.trial_ends_at, v_now), v_now)
                  else greatest(coalesce(s.current_period_end, v_now), v_now) end;
  v_days := case when v_trial or coalesce(s.free_until > v_now, false) then 0   -- FREE-DAYS
                  else greatest(0, (v_until at time zone v_tz)::date - v_today) end;
  -- NO-EXIT-CHARGE (Muheez, 22 Dec): leaving costs nothing on any plan. They keep access to the end of what they paid
  -- for, and nothing is refunded. The app checks the amount is 0 before it cancels.
  v_fee := 0;

  return jsonb_build_object(
    'subscription_id', s.id,
    'status', s.status,
    'in_trial', v_trial or coalesce(s.free_until > v_now, false),
    'access_until', v_until,
    'days_remaining', v_days,
    'fee_kobo', coalesce(v_fee, 0),
    'amount_kobo', v_days * coalesce(v_fee, 0),
    'voice_notes', 0,
    'plan_months', v_months);
end;
$function$;
