-- public.admin_mark_membership_paid(p_space uuid, p_user uuid, p_reference text, p_expected_kobo bigint)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270202130000_admin_payments.sql
--   20270221570000_plans01_long_plans.sql
--   20270222255000_free_days.sql
--   20270222285000_money_after_stopping.sql
--   20270222940000_fee_deadline.sql
--   20270222996500_same_date.sql

CREATE OR REPLACE FUNCTION public.admin_mark_membership_paid(p_space uuid, p_user uuid, p_reference text, p_expected_kobo bigint DEFAULT NULL::bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_reference text := btrim(p_reference);
  v_now timestamptz := private.rules_now();
  v_sub public.subscriptions;
  v_plan public.member_plans;
  v_payment public.payments;
  v_invoice uuid;
  v_start timestamptz;
  v_end timestamptz;
  v_from timestamptz;   -- SAME-DATE
begin
  if not private.has_role(p_space, '{owner}') then raise exception 'owner_required' using errcode = '42501'; end if;
  if v_reference is null or v_reference !~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{5,99}$' then
    raise exception 'payment_reference_required' using errcode = '22023';
  end if;
  if private.leaving_for_good(p_user) then raise exception 'member_unavailable' using errcode = '22023'; end if;
  perform 1 from public.memberships where space_id = p_space and user_id = p_user and status = 'active' for no key update;
  if not found then raise exception 'member_unavailable' using errcode = '22023'; end if;
  select * into v_payment from public.payments where reference = v_reference;
  if found then
    if v_payment.recorded_manually and v_payment.space_id = p_space and v_payment.user_id = p_user then return; end if;
    raise exception 'payment_reference_in_use' using errcode = '22023';
  end if;

  select * into v_sub from public.subscriptions where space_id = p_space and user_id = p_user
    and status not in ('ended', 'cancelled') for update;
  if v_sub.cancel_at_period_end or private.days_left_after_cancel(p_space, p_user) then raise exception 'membership_cancel_pending' using errcode = '22023'; end if;
  if v_sub.id is not null then
    -- PLANS-01 (Reviewer): switched off, a move already chosen is ignored and her own plan is charged.
    select * into v_plan from public.member_plans where id = coalesce(case when public.feature_enabled('long_plans', v_sub.space_id) then v_sub.next_plan_id end, v_sub.plan_id);
  else
    select * into v_plan from public.member_plans where space_id = p_space and active order by created_at, id limit 1;
  end if;
  if v_plan.id is null or v_plan.amount_kobo <= 0 then raise exception 'membership_plan_unavailable' using errcode = '22023'; end if;
  if p_expected_kobo is not null and p_expected_kobo <> v_plan.amount_kobo then
    raise exception 'amount_changed' using errcode = 'P0001';
  end if;
  if v_sub.id is null then
    insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at, free_waits)
    select p_space, p_user, v_plan.id, 'active', f, f is not null from private.newcomer_free_until(p_space, p_user) f returning * into v_sub;
  end if;
  select x.o_start, x.o_end, x.o_from into v_start, v_end, v_from from private.same_date_period(v_sub, v_now, v_plan.interval_months) x;   -- FREE-DAYS, SAME-DATE
  insert into public.invoices (space_id, user_id, subscription_id, amount_kobo, currency, period_start, period_end, status, due_at, paid_at, plan_id)
    values (p_space, p_user, v_sub.id, v_plan.amount_kobo, v_plan.currency, v_start, v_end, 'paid', v_now, v_now, v_plan.id)
    returning id into v_invoice;
  insert into public.payments (space_id, user_id, invoice_id, reference, amount_kobo, currency, status, channel,
    paid_at, verified_at, recorded_manually, plan_id)
    values (p_space, p_user, v_invoice, v_reference, v_plan.amount_kobo, v_plan.currency, 'success', 'other', v_now, v_now, true, v_plan.id)
    returning * into v_payment;
  update public.subscriptions set status = 'active', current_period_start = v_start, same_date_from = v_from, current_period_end = v_end,
    next_charge_at = v_end, failed_attempts = 0, grace_ends_at = null, unpaid_since = null, trial_ends_at = null, free_until = case when private.trial_end(v_sub) > v_now then v_start else free_until end,
    plan_id = v_plan.id, next_plan_id = case when next_plan_id = v_plan.id then null else next_plan_id end where id = v_sub.id;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'payment.marked_paid', 'payments', v_payment.id,
    jsonb_build_object('member_id', p_user, 'reference', v_reference, 'amount_kobo', v_plan.amount_kobo));
end $function$;
