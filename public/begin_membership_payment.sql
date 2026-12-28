-- public.begin_membership_payment(p_space uuid, p_user uuid, p_email text, p_plan uuid)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270106090000_checkout.sql
--   20270220092000_fee_exempt_roles.sql
--   20270220101000_payment_followups.sql
--   20270221280000_a05_one_checkout.sql
--   20270221570000_plans01_long_plans.sql
--   20270222285000_money_after_stopping.sql
--   20270222930000_no_fee.sql

CREATE OR REPLACE FUNCTION public.begin_membership_payment(p_space uuid, p_user uuid, p_email text, p_plan uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_plan public.member_plans;
  v_sub public.subscriptions;
  v_invoice uuid;
  v_payment uuid;
  v_reference text := 'wmt_' || replace(gen_random_uuid()::text, '-', '');
  v_now timestamptz := private.rules_now();
  v_open record;
  v_chosen public.member_plans;
begin
  if p_user is null or not exists (select 1 from public.memberships
                                     where space_id = p_space and user_id = p_user and status = 'active') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- Dec-46: owners and admins never pay a membership fee.
  if private.pays_no_fee(p_space, p_user) then  -- NO-FEE (930000): owners, admins and members made free
    raise exception 'exempt' using errcode = 'P0001';
  end if;
  if private.leaving_for_good(p_user) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if private.days_left_after_cancel(p_space, p_user) then raise exception 'already_leaving' using errcode = 'P0001'; end if;
  if coalesce(btrim(p_email), '') = '' then raise exception 'no_email' using errcode = '22023'; end if;

  -- Already paid for more than a week ahead: nothing to pay now (renewals come from the card, PAY-04).
  select * into v_sub from public.subscriptions
   where space_id = p_space and user_id = p_user and status not in ('cancelled', 'ended')
   order by created_at desc limit 1;

  -- PAY-07 (audit, 6 Dec): the member pays their own plan's price (the one their trial started on),
  -- not whatever the Space's plan is today. A member with no subscription yet takes the Space's plan.
  -- PLANS-01: a move to a longer plan is charged from the next payment on, so that payment is the new plan's.
  if v_sub.plan_id is not null then
    -- PLANS-01 (Reviewer): switched off, a move already chosen is ignored and her own plan is charged.
    select * into v_plan from public.member_plans where id = coalesce(case when public.feature_enabled('long_plans', v_sub.space_id) then v_sub.next_plan_id end, v_sub.plan_id);
  end if;
  if v_plan.id is null then
    select * into v_plan from public.member_plans where space_id = p_space and active order by created_at limit 1;
  end if;
  -- PLANS-01: a plan chosen in the app (switched off: refused). Only her first payment, after the trial or on
  -- joining, chooses it; after that a longer plan starts at the next payment (choose_next_plan).
  if p_plan is not null then
    if not public.feature_enabled('long_plans', p_space) then raise exception 'plans_off' using errcode = 'P0001'; end if;
    select * into v_chosen from public.member_plans
     where id = p_plan and space_id = p_space and (active or offered) and amount_kobo > 0;
    if v_chosen.id is null then raise exception 'bad_plan' using errcode = '22023'; end if;
    if v_sub.id is null or v_sub.current_period_end is null then
      v_plan := v_chosen;
    elsif v_chosen.id <> v_plan.id then
      raise exception 'plan_change_at_renewal' using errcode = 'P0001';
    end if;
  end if;
  if v_plan.id is null or v_plan.amount_kobo <= 0 then raise exception 'no_plan' using errcode = 'P0001'; end if;
  if v_sub.status = 'active' and v_sub.current_period_end > v_now + interval '7 days' then
    raise exception 'already_paid' using errcode = 'P0001';
  end if;

  -- A-05: one checkout at a time per member and Space. Two starts at once queue on this lock, so the
  -- second sees the first one's pending payment instead of opening another Paystack transaction.
  perform pg_advisory_xact_lock(hashtextextended('a05_checkout:' || p_space::text || ':' || p_user::text, 0));
  -- NO-FEE (930000): asked again under the lock, in case the owner took the fee off while this one waited.
  if private.pays_no_fee(p_space, p_user) then raise exception 'exempt' using errcode = 'P0001'; end if;

  -- A card renewal (wmt_r…) is already being charged: paying by hand now would pay twice.
  if exists (select 1 from public.payments
              where space_id = p_space and user_id = p_user and status = 'pending' and reference like 'wmt\_r%'
                and created_at > v_now - interval '1 day') then
    raise exception 'renewal_pending' using errcode = 'P0001';
  end if;

  -- A-05: reuse the member's open checkout from the last 30 minutes (a closed Popup, a second tab,
  -- a double tap) rather than opening a second one that could also be paid.
  select p.id, p.reference, p.amount_kobo, p.currency, p.created_at, p.plan_id, a.access_code into v_open
    from public.payments p
    left join private.checkout_access a on a.payment_id = p.id
   where p.space_id = p_space and p.user_id = p_user and p.kind = 'membership' and p.status = 'pending'
     and p.reference ~ '^wmt_[0-9a-f]{32}$' and p.created_at > now() - interval '30 minutes'
   order by p.created_at desc limit 1;
  if v_open.id is not null then
    if v_open.access_code is not null and v_open.amount_kobo = v_plan.amount_kobo
       and v_open.plan_id is not distinct from v_plan.id then
      return jsonb_build_object('payment_id', v_open.id, 'reference', v_open.reference, 'amount_kobo', v_open.amount_kobo,
                                'currency', v_open.currency, 'access_code', v_open.access_code, 'reused', true);
    end if;
    -- Started under two minutes ago and Paystack hasn't answered it yet: that checkout is still opening.
    if v_open.access_code is null and v_open.created_at > now() - interval '2 minutes' then
      raise exception 'checkout_open' using errcode = 'P0001';
    end if;
    -- Older with no Paystack transaction, or for an old price or another plan: it can't be paid, so close it.
    perform public.abandon_payment(v_open.reference, 'a05: replaced by a new checkout');
  end if;

  insert into public.billing_customers as c (space_id, user_id, email)
  values (p_space, p_user, btrim(p_email))
  on conflict (space_id, user_id) do update set email = excluded.email;

  insert into public.invoices (space_id, user_id, subscription_id, kind, amount_kobo, currency, status, due_at, plan_id)
  values (p_space, p_user, v_sub.id, 'membership', v_plan.amount_kobo, v_plan.currency, 'open', v_now, v_plan.id)
  returning id into v_invoice;

  insert into public.payments (space_id, user_id, invoice_id, reference, amount_kobo, currency, kind, status, plan_id)
  values (p_space, p_user, v_invoice, v_reference, v_plan.amount_kobo, v_plan.currency, 'membership', 'pending', v_plan.id)
  returning id into v_payment;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, p_user, 'payment.started', 'payments', v_payment,
          jsonb_build_object('reference', v_reference, 'amount_kobo', v_plan.amount_kobo, 'plan_id', v_plan.id,
                             'interval_months', v_plan.interval_months));

  return jsonb_build_object('payment_id', v_payment, 'reference', v_reference,
                            'amount_kobo', v_plan.amount_kobo, 'currency', v_plan.currency, 'interval_months', v_plan.interval_months);
end;
$function$;
