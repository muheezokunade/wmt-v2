-- public.fee_free_detail(p_space uuid, p_user uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222930000_no_fee.sql

CREATE OR REPLACE FUNCTION public.fee_free_detail(p_space uuid, p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  f private.fee_free;
  v_sub public.subscriptions;
  v_plan public.member_plans;
  v_today date;
  v_zone text := coalesce((select p.time_zone from public.profiles p where p.id = p_user), 'Africa/Lagos');
begin
  if not private.has_role(p_space, '{owner}') then raise exception 'owner_required' using errcode = '42501'; end if;
  if not exists (select 1 from public.memberships where space_id = p_space and user_id = p_user and status = 'active') then
    raise exception 'not_a_member' using errcode = 'P0001';
  end if;
  select * into f from private.fee_free where space_id = p_space and user_id = p_user;
  select * into v_sub from public.subscriptions
   where space_id = p_space and user_id = p_user and status not in ('cancelled', 'ended') order by created_at desc limit 1;
  select * into v_plan from public.member_plans where space_id = p_space and active order by created_at limit 1;
  v_today := private.member_date(p_space, p_user);
  return jsonb_build_object(
    'on', f.user_id is not null,
    'since', (f.since at time zone v_zone)::date,
    'reason', f.reason,
    -- Paid time still to run, which turning it on doesn't refund: the last paid day, as Membership says it.
    'paid_until', case when v_sub.status = 'active' and v_sub.current_period_end > private.rules_now()
                       then ((v_sub.current_period_end at time zone v_zone) - interval '1 day')::date end,
    'open_request', exists (select 1 from public.extension_requests r where r.space_id = p_space and r.user_id = p_user
                              and r.status = 'pending' and r.subscription_id is not null),
    -- Only a block stops ticking: in the 5 days' grace (past_due) she can still tick.
    'fee_block', coalesce(v_sub.status = 'blocked', false),
    'starts_on', v_today,
    'amount_kobo', case when v_plan.amount_kobo > 0 then v_plan.amount_kobo end,
    'grace_until', v_today + 5);
end;
$function$;
