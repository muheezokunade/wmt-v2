-- public.membership_plans(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221570000_plans01_long_plans.sql

CREATE OR REPLACE FUNCTION public.membership_plans(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_sub public.subscriptions;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into v_sub from public.subscriptions
   where space_id = p_space and user_id = v_user and status not in ('cancelled', 'ended')
   order by created_at desc limit 1;
  return jsonb_build_object(
    'on', public.feature_enabled('long_plans', p_space),
    'plans', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'months', p.interval_months, 'amount_kobo', p.amount_kobo,
                                                           'currency', p.currency) order by p.interval_months)
                         from public.member_plans p
                        where p.space_id = p_space and (p.active or p.offered) and p.amount_kobo > 0), '[]'::jsonb),
    'mine', (select jsonb_build_object('id', p.id, 'months', p.interval_months, 'amount_kobo', p.amount_kobo, 'currency', p.currency)
               from public.member_plans p where p.id = v_sub.plan_id),
    'next', (select jsonb_build_object('id', p.id, 'months', p.interval_months, 'amount_kobo', p.amount_kobo, 'currency', p.currency)
               from public.member_plans p where p.id = case when public.feature_enabled('long_plans', v_sub.space_id) then v_sub.next_plan_id end),
    -- Her first payment chooses the plan: before it (trial, or joining) she can pick any.
    'first_payment', v_sub.id is null or v_sub.current_period_end is null);
end;
$function$;
