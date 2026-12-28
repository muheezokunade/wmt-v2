-- public.apply_payment_reversal(p_reference text, p_kind text, p_amount_kobo bigint, p_refund_id bigint)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270117090000_payment_reversals.sql
--   20270221102000_f05_reversal.sql
--   20270221230000_f18_08_partial_refunds.sql
--   20270221410000_f18_12_duplicate_checkout.sql
--   20270221570000_plans01_long_plans.sql
--   20270221770000_pay_beta_1_refund_card.sql
--   20270221990000_refund_days.sql
--   20270222940000_fee_deadline.sql

CREATE OR REPLACE FUNCTION public.apply_payment_reversal(p_reference text, p_kind text, p_amount_kobo bigint, p_refund_id bigint DEFAULT NULL::bigint)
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
  v_kept jsonb;
  v_end timestamptz;
  v_refunded bigint;
  v_spare public.payments;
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
    -- F18-12: the payment refunded is the one that gave the month, and the flagged second one still
    -- stands. She has paid once, so the month stays and the second payment is what paid for it.
    if p.kind = 'membership' and not private.gave_no_month(p.id) then
      select q.* into v_spare from public.payments q
       where q.space_id = p.space_id and q.user_id = p.user_id and q.kind = 'membership' and q.status = 'success'
         and private.gave_no_month(q.id)
         and exists (select 1 from public.audit_log a where a.target_id = q.id and a.action = 'payment.duplicate'
                        and a.details ->> 'other_reference' = p.reference)
       order by q.created_at limit 1 for update;
      if v_spare.id is not null then
        update public.invoices d set subscription_id = i.subscription_id, period_start = i.period_start, period_end = i.period_end
          from public.invoices i where d.id = v_spare.invoice_id and i.id = p.invoice_id;
        insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
        values (p.space_id, null, 'payment.duplicate_kept', 'payments', v_spare.id,
                jsonb_build_object('reference', v_spare.reference, 'other_reference', p.reference));
      end if;
    end if;
    -- The month it paid for is taken back (memberships only; never before now), if it gave one.
    if p.kind = 'membership' and v_spare.id is null and not private.gave_no_month(p.id) then
      select * into v_sub from public.subscriptions
       where space_id = p.space_id and user_id = p.user_id and status not in ('cancelled', 'ended')
       order by created_at desc limit 1 for update;
      if v_sub.id is not null and v_sub.current_period_end is not null then
        -- PLANS-01: the months this payment bought (12 for a 12-month plan), never the plan she is on now. A payment
        -- with no plan (none since this migration) counts as one month.
        v_months := coalesce((select interval_months from public.member_plans where id = p.plan_id), 1);
        -- REFUND-DAYS: what she keeps comes from her retained paid invoices, not from calendar months taken off the end.
        v_kept := private.period_without(v_sub.id, p.id, v_months);
        -- 'untouched': the payment refunded isn't part of the period she is paid to now (see above). The period stands.
        if v_kept ->> 'basis' <> 'untouched' then
          v_end := (v_kept ->> 'end')::timestamptz;
          v_paid_through := greatest(private.rules_now(), v_end);
          update public.subscriptions
             set current_period_start = case
                   when (v_kept ->> 'start')::timestamptz < v_paid_through then (v_kept ->> 'start')::timestamptz
                   when current_period_start < v_paid_through then current_period_start
                   else v_paid_through - make_interval(months => v_months) end,
                 current_period_end = v_paid_through,
                 next_charge_at = v_paid_through
           where id = v_sub.id;
          -- Nothing left paid: past due with the usual grace, so they can pay again.
          if v_end <= private.rules_now() then
            update public.subscriptions
               set status = 'past_due', unpaid_since = private.rules_now(),
                   grace_ends_at = private.fee_deadline(space_id, user_id, private.rules_now()), failed_attempts = 0
             where id = v_sub.id and status in ('active', 'past_due');
          end if;
        end if;
        insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
        values (p.space_id, null, 'subscription.period_taken_back', 'subscriptions', v_sub.id,
                jsonb_build_object('reference', p.reference, 'months', v_months, 'kind', p_kind, 'basis', v_kept ->> 'basis',
                                   'from', v_sub.current_period_end, 'to', coalesce(v_paid_through, v_sub.current_period_end)));
        -- PLANS-01 (Reviewer, 18 Dec): a 3, 6 or 12-month payment fully refunded or charged back puts her back on the
        -- Space's monthly plan, and her card is never charged again by itself: if she comes back she pays N5,000
        -- through the renew link, never another N50,000 taken automatically.
        if v_months > 1 then
          update public.subscriptions
             set plan_id = coalesce((select m.id from public.member_plans m where m.space_id = p.space_id and m.active
                                      order by m.created_at limit 1), plan_id),
                 next_plan_id = null, payment_method_id = null
           where id = v_sub.id;
          insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
          values (p.space_id, null, 'subscription.back_to_monthly', 'subscriptions', v_sub.id,
                  jsonb_build_object('reference', p.reference, 'months', v_months, 'kind', p_kind));
        end if;
        -- PAY-BETA-1 (Reviewer, 19 Dec): any plan length. A payment refunded or charged back in full takes her card off
        -- renewals, so nothing is taken again by itself: before this a monthly one went past due with next_charge_at
        -- now, and claim_renewals charged the same card N5,000 again within a minute. The card itself is kept; she
        -- pays again herself from Membership if she wants to.
        update public.subscriptions set payment_method_id = null
         where id = v_sub.id and payment_method_id is not null;
        if found then
          insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
          values (p.space_id, null, 'subscription.card_removed', 'subscriptions', v_sub.id,
                  jsonb_build_object('reference', p.reference, 'months', v_months, 'kind', p_kind));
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
