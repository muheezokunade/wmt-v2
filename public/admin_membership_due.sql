-- public.admin_membership_due(p_space uuid, p_user uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221570000_plans01_long_plans.sql
--   20270222800000_owner_only.sql

CREATE OR REPLACE FUNCTION public.admin_membership_due(p_space uuid, p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_sub public.subscriptions;
  v_plan public.member_plans;
begin
  if not private.has_role(p_space, '{owner}') then /* OWNER-ONLY */ raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into v_sub from public.subscriptions where space_id = p_space and user_id = p_user and status not in ('ended', 'cancelled');
  if v_sub.id is not null then
    -- PLANS-01 (Reviewer): switched off, a move already chosen is ignored and her own plan is charged.
    select * into v_plan from public.member_plans where id = coalesce(case when public.feature_enabled('long_plans', v_sub.space_id) then v_sub.next_plan_id end, v_sub.plan_id);
  else
    select * into v_plan from public.member_plans where space_id = p_space and active order by created_at, id limit 1;
  end if;
  if v_plan.id is null then return null; end if;
  return jsonb_build_object('amount_kobo', v_plan.amount_kobo, 'currency', v_plan.currency, 'months', v_plan.interval_months);
end;
$function$;
