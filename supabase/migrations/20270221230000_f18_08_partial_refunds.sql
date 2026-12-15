-- F18-08 (F-18 review, #271): refunds in parts never reversed the payment.
--
-- apply_payment_reversal compared each refund with the whole payment. A NGN 5,000 payment refunded
-- as NGN 2,500 + NGN 2,500 stayed 'success' and the member kept the month it paid for; a third
-- NGN 2,500 was accepted too (NGN 7,500 recorded against NGN 5,000). A partial refund delivered
-- again failed on refunds_paystack_refund_id_key instead of counting as already applied.
--
-- Fix: a refund id already recorded returns 'already'; each refund is capped at what is left of the
-- payment; the payment is reversed (and its month taken back, as before) once processed refunds and
-- chargebacks cover it. A single full refund or chargeback behaves exactly as before. Grants are
-- kept by create or replace.

create or replace function public.apply_payment_reversal(p_reference text, p_kind text, p_amount_kobo bigint, p_refund_id bigint DEFAULT NULL::bigint)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  p public.payments;
  v_sub public.subscriptions;
  v_months integer;
  v_amount bigint;
  v_paid_through timestamptz;
  v_retained_start timestamptz;
  v_refunded bigint;
begin
  if p_kind not in ('refund', 'chargeback') then raise exception 'bad_kind' using errcode = '22023'; end if;
  select * into p from public.payments where reference = p_reference for update;
  if p.id is null then return 'unknown'; end if;
  if p.status = 'reversed' then return 'already'; end if;
  if p.status <> 'success' then return 'not_paid'; end if;
  -- F18-08: the same processed refund delivered again is already counted (a pending admin request
  -- with this id is completed below, as before); and a refund is measured against
  -- what is left of the payment, so parts that add up to the whole reverse it.
  if p_refund_id is not null and exists (select 1 from public.refunds where paystack_refund_id = p_refund_id and status = 'processed') then
    return 'already';
  end if;
  select coalesce(sum(amount_kobo), 0) into v_refunded from public.refunds where payment_id = p.id and status = 'processed';
  if v_refunded >= p.amount_kobo then return 'already'; end if;
  v_amount := least(coalesce(nullif(p_amount_kobo, 0), p.amount_kobo), p.amount_kobo - v_refunded);

  insert into public.refunds (space_id, payment_id, amount_kobo, status, reason, paystack_refund_id, processed_at)
  values (p.space_id, p.id, v_amount, 'processed', p_kind, p_refund_id, private.rules_now());

  if v_refunded + v_amount >= p.amount_kobo then
    update public.payments set status = 'reversed', gateway_response = left(p_kind || ': reversed', 200) where id = p.id;
    -- The month it paid for is taken back (memberships only; never before now).
    if p.kind = 'membership' then
      select * into v_sub from public.subscriptions
       where space_id = p.space_id and user_id = p.user_id and status not in ('cancelled', 'ended')
       order by created_at desc limit 1 for update;
      if v_sub.id is not null and v_sub.current_period_end is not null then
        v_months := coalesce((select interval_months from public.member_plans where id = v_sub.plan_id), 1);
        v_paid_through := greatest(private.rules_now(), v_sub.current_period_end - make_interval(months => v_months));
        -- A payment made ahead sets current_period_start to the future period.
        -- When that period is reversed, recover the retained invoice start where available;
        -- older imports may have no linked invoice, so use the valid plan period ending here.
        if v_sub.current_period_start >= v_paid_through then
          select i.period_start into v_retained_start
            from public.invoices i
           where i.space_id=p.space_id and i.user_id=p.user_id and i.subscription_id=v_sub.id
             and i.status='paid' and i.period_end=v_paid_through and i.period_start<v_paid_through
             and exists(select from public.payments q where q.invoice_id=i.id and q.status='success')
           order by i.period_start desc limit 1;
        end if;
        update public.subscriptions
           set current_period_start = case when v_sub.current_period_start >= v_paid_through
                 then coalesce(v_retained_start, v_paid_through - make_interval(months => v_months))
                 else v_sub.current_period_start end,
               current_period_end = v_paid_through,
               next_charge_at = v_paid_through
         where id = v_sub.id;
        -- Nothing left paid: past due with the usual grace, so they can pay again.
        if v_sub.current_period_end - make_interval(months => v_months) <= private.rules_now() then
          update public.subscriptions
             set status = 'past_due', grace_ends_at = private.rules_now() + interval '5 days', failed_attempts = 0
           where id = v_sub.id and status in ('active', 'past_due');
        end if;
      end if;
    end if;
  end if;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p.space_id, null, 'payment.' || p_kind, 'payments', p.id,
          jsonb_build_object('reference', p_reference, 'amount_kobo', v_amount, 'full', v_refunded + v_amount >= p.amount_kobo,
                             'refunded_before_kobo', v_refunded));
  return 'applied';
end;
$function$;
