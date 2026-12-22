-- public.choose_next_plan(p_space uuid, p_plan uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221570000_plans01_long_plans.sql

CREATE OR REPLACE FUNCTION public.choose_next_plan(p_space uuid, p_plan uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_sub public.subscriptions;
  v_now public.member_plans;
  v_next public.member_plans;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not public.feature_enabled('long_plans', p_space) then raise exception 'plans_off' using errcode = 'P0001'; end if;
  select * into v_sub from public.subscriptions
   where space_id = p_space and user_id = v_user and status not in ('cancelled', 'ended')
   order by created_at desc limit 1 for update;
  -- Before her first payment she simply chooses at checkout; cancelled, there is no next payment.
  if v_sub.id is null or v_sub.current_period_end is null or v_sub.cancel_at_period_end
     or v_sub.status not in ('active', 'past_due') then
    raise exception 'no_next_payment' using errcode = 'P0001';
  end if;
  -- One at a time with the payment: a renewal being charged now keeps the plan it was started with.
  if exists (select 1 from public.payments x
              where x.space_id = p_space and x.user_id = v_user and x.kind = 'membership' and x.status = 'pending'
                and x.created_at > private.rules_now() - case when x.reference like 'wmt\_r%' then interval '1 day' else interval '1 hour' end) then
    raise exception 'payment_in_progress' using errcode = 'P0001';
  end if;
  select * into v_now from public.member_plans where id = v_sub.plan_id;
  if p_plan is not null then
    select * into v_next from public.member_plans
     where id = p_plan and space_id = p_space and (active or offered) and amount_kobo > 0;
    if v_next.id is null then raise exception 'bad_plan' using errcode = '22023'; end if;
    if v_next.interval_months <= coalesce(v_now.interval_months, 1) then raise exception 'not_longer' using errcode = 'P0001'; end if;
  end if;
  update public.subscriptions set next_plan_id = v_next.id where id = v_sub.id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_user, case when v_next.id is null then 'subscription.next_plan_undone' else 'subscription.next_plan' end,
          'subscriptions', v_sub.id,
          jsonb_build_object('from_plan', v_sub.plan_id, 'to_plan', v_next.id, 'months', v_next.interval_months,
                             'amount_kobo', v_next.amount_kobo, 'from', v_sub.next_charge_at));
  return jsonb_build_object('next_plan_id', v_next.id, 'months', v_next.interval_months, 'amount_kobo', v_next.amount_kobo,
                            'from', v_sub.next_charge_at);
end;
$function$;
