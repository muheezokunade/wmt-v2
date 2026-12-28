-- public.apply_payment_success(p_reference text, p_verified jsonb)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20261230090000_payment_webhooks.sql
--   20270221231000_f18_09_invoice_periods.sql
--   20270221245000_f18_11_payment_after_cancel.sql
--   20270221310000_f17_success_after_reversal.sql
--   20270221410000_f18_12_duplicate_checkout.sql
--   20270221570000_plans01_long_plans.sql
--   20270222255000_free_days.sql
--   20270222285000_money_after_stopping.sql
--   20270222540000_late_payment_arrived.sql
--   20270222930000_no_fee.sql
--   20270222940000_fee_deadline.sql

CREATE OR REPLACE FUNCTION public.apply_payment_success(p_reference text, p_verified jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  p public.payments;
  v_plan public.member_plans;
  v_sub public.subscriptions;
  v_customer uuid;
  v_method uuid;
  v_paid_at timestamptz := coalesce(nullif(p_verified ->> 'paid_at', '')::timestamptz, now());
  v_auth jsonb := p_verified -> 'authorization';
  v_start timestamptz;
  v_channel public.payment_channel;
  v_cancelled public.subscriptions;
  v_first public.payments;
  v_months integer;
begin
  -- MONEY-AFTER-STOPPING: the same turn as request_account_deletion, taken before the payment's own row.
  perform private.leaving_for_good((select user_id from public.payments where reference = p_reference));
  select * into p from public.payments where reference = p_reference for update;
  if p.id is null then return 'unknown'; end if;
  if p.status = 'success' then return 'already'; end if;
  -- F-17: a chargeback or a full refund reversed it. A success that still arrives (a late webhook,
  -- a retry, the pending sweep) never reopens it or adds a period; one audit row says it came.
  if p.status = 'reversed' then
    if not exists (select 1 from public.audit_log a where a.target_id = p.id and a.action = 'payment.success_after_reversal') then
      insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
      values (p.space_id, null, 'payment.success_after_reversal', 'payments', p.id,
              jsonb_build_object('reference', p.reference, 'amount_kobo', p.amount_kobo));
    end if;
    return 'already';
  end if;
  if coalesce(p_verified ->> 'status', '') <> 'success'
     or (p_verified ->> 'amount')::bigint is distinct from p.amount_kobo
     or upper(coalesce(p_verified ->> 'currency', '')) <> p.currency then
    update public.payments set gateway_response = left('mismatch: ' || coalesce(p_verified ->> 'status', '?') || ' '
           || coalesce(p_verified ->> 'amount', '?') || ' ' || coalesce(p_verified ->> 'currency', '?'), 200)
     where id = p.id;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (p.space_id, null, 'payment.mismatch', 'payments', p.id, jsonb_build_object('reference', p_reference));
    return 'mismatch';
  end if;

  v_channel := case p_verified ->> 'channel'
    when 'card' then 'card' when 'bank_transfer' then 'bank_transfer' when 'ussd' then 'ussd' when 'bank' then 'bank'
    when 'mobile_money' then 'mobile_money' when 'qr' then 'qr' else 'other' end;

  -- The member's Paystack customer.
  if p.user_id is not null then
    insert into public.billing_customers as c (space_id, user_id, paystack_customer_code, email)
    values (p.space_id, p.user_id, p_verified #>> '{customer,customer_code}', coalesce(p_verified #>> '{customer,email}', ''))
    on conflict (space_id, user_id) do update
      set paystack_customer_code = coalesce(excluded.paystack_customer_code, c.paystack_customer_code),
          email = case when excluded.email <> '' then excluded.email else c.email end
    returning c.id into v_customer;
  end if;

  -- A reusable card authorization, for renewals (PAY-04). Never the card number.
  if v_customer is not null and coalesce((v_auth ->> 'reusable')::boolean, false) and v_auth ->> 'authorization_code' is not null then
    update public.payment_methods set is_default = false where customer_id = v_customer and is_default;
    insert into public.payment_methods as m (space_id, customer_id, authorization_code, signature, channel, card_brand, last4,
                                             exp_month, exp_year, bank, reusable, is_default)
    values (p.space_id, v_customer, v_auth ->> 'authorization_code', v_auth ->> 'signature', v_channel, v_auth ->> 'brand',
            v_auth ->> 'last4', nullif(v_auth ->> 'exp_month', '')::smallint, nullif(v_auth ->> 'exp_year', '')::smallint,
            v_auth ->> 'bank', true, true)
    on conflict (customer_id, authorization_code) do update set is_default = true, disabled_at = null
    returning m.id into v_method;
  end if;

  update public.payments
     set status = 'success', paystack_id = nullif(p_verified ->> 'id', '')::bigint, channel = v_channel,
         fees_kobo = nullif(p_verified ->> 'fees', '')::bigint, paid_at = v_paid_at, verified_at = now(),
         gateway_response = left(p_verified ->> 'gateway_response', 200), payment_method_id = coalesce(v_method, payment_method_id)
   where id = p.id;
  if p.invoice_id is not null then
    update public.invoices set status = 'paid', paid_at = v_paid_at where id = p.invoice_id;
  end if;

  -- Membership: one more period, from the later of now-paid and the current period's end.
  if p.kind = 'membership' and p.user_id is not null then
    select * into v_sub from public.subscriptions
     where space_id = p.space_id and user_id = p.user_id and status not in ('cancelled', 'ended')
     order by created_at desc limit 1 for update;
    if v_sub.id is null then
      -- F18-11: a payment begun before she cancelled that arrives after it never restarts the
      -- membership. It stays paid, and admins see it flagged for a refund by hand.
      select s.* into v_cancelled from public.subscriptions s
       where s.space_id = p.space_id and s.user_id = p.user_id and s.status in ('cancelled', 'ended')
         and s.cancelled_at is not null and s.cancelled_at >= p.created_at
       order by s.cancelled_at desc limit 1;
    end if;
    if v_sub.id is null and (v_cancelled.id is not null or private.leaving_for_good(p.user_id) or private.pays_no_fee(p.space_id, p.user_id)
         -- They've left the group since they started paying.
         or not exists (select 1 from public.memberships where space_id = p.space_id and user_id = p.user_id and status in ('active', 'deactivated'))) then
      insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
      values (p.space_id, null, 'payment.after_cancel', 'payments', p.id,
              jsonb_build_object('reference', p_reference, 'amount_kobo', p.amount_kobo, 'cancelled_at', v_cancelled.cancelled_at));
    elsif v_sub.id is null then
      -- PLANS-01: the plan this payment was for, or (older payments) the Space's monthly plan.
      select * into v_plan from public.member_plans where id = p.plan_id;
      if v_plan.id is null then
        select * into v_plan from public.member_plans where space_id = p.space_id and active order by created_at limit 1;
      end if;
      if v_plan.id is not null then
        insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at, free_waits)
        select p.space_id, p.user_id, v_plan.id, 'active', f, f is not null from private.newcomer_free_until(p.space_id, p.user_id) f
        returning * into v_sub;
      end if;
    else
      -- PLANS-01: the plan this payment was for (a first payment's choice, or the next plan); else hers.
      select * into v_plan from public.member_plans where id = coalesce(p.plan_id, v_sub.plan_id);
    end if;
    -- F18-12: she had two checkouts open at once and both were paid. The other one already gave her the
    -- month she is in, so this one is kept as paid, gives no second month, and is flagged for a refund
    -- by hand. A checkout opened after the other was paid is a month bought on purpose: it still counts.
    -- Two that land together wait for each other on the subscription row above.
    if v_sub.id is not null and v_sub.current_period_end > v_paid_at then
      select q.* into v_first from public.payments q
       where q.space_id = p.space_id and q.user_id = p.user_id and q.id <> p.id
         and q.kind = 'membership' and q.status = 'success'
         and coalesce(q.verified_at, q.paid_at, q.created_at) > p.created_at
         and not private.gave_no_month(q.id)
       order by coalesce(q.verified_at, q.paid_at, q.created_at) desc limit 1;
    end if;
    if v_first.id is not null then
      insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
      values (p.space_id, null, 'payment.duplicate', 'payments', p.id,
              jsonb_build_object('reference', p_reference, 'amount_kobo', p.amount_kobo, 'other_reference', v_first.reference));
    elsif v_sub.id is not null then
      -- PLANS-01: the months the payment's own plan gives. A payment with no plan (none since this migration) buys one.
      v_months := case when p.plan_id is not null then coalesce(v_plan.interval_months, 1) else 1 end;
      v_start := greatest(v_paid_at, v_sub.current_period_end, private.trial_end(v_sub));   -- FREE-DAYS
      update public.subscriptions
         set status = 'active', current_period_start = v_start,
             current_period_end = v_start + make_interval(months => v_months),
             next_charge_at = v_start + make_interval(months => v_months),
             failed_attempts = 0, grace_ends_at = null, unpaid_since = null, trial_ends_at = null, free_until = case when private.trial_end(v_sub) > v_paid_at then v_start else free_until end,
             payment_method_id = coalesce(v_method, payment_method_id),
             -- PLANS-01: from this payment she is on the plan it paid for; a move it carried out is done.
             plan_id = case when p.plan_id is not null then v_plan.id else plan_id end,
             next_plan_id = case when p.plan_id is not null and next_plan_id = p.plan_id then null else next_plan_id end
       where id = v_sub.id;
      -- PAY-LATE: it took long enough that they've left the page.
      perform private.say_late_payment(p, v_start + make_interval(months => v_months));
      if v_sub.failed_attempts > 0 and private.rules_now() - p.created_at <= interval '30 minutes' then
        perform private.queue_notification(p.space_id, p.user_id, 'system', 'Your payment arrived',
          'You''re paid up to ' || to_char((v_start + make_interval(months => v_months)) at time zone private.member_time_zone(p.space_id, p.user_id)
                                        - interval '1 day', 'FMDD FMMonth') || '.',
          '/you/membership', 'payment-late:' || p.id);
      end if;
      if p.invoice_id is not null then
        -- F18-09: record the period this payment bought on its invoice, whether or not the invoice
        -- already named the subscription (checkout during a trial, card renewals).
        update public.invoices set subscription_id = v_sub.id, period_start = v_start,
               period_end = v_start + make_interval(months => v_months)
         where id = p.invoice_id and period_start is null;
      end if;
    end if;
  end if;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p.space_id, null, 'payment.succeeded', 'payments', p.id,
          jsonb_build_object('reference', p_reference, 'amount_kobo', p.amount_kobo, 'channel', v_channel, 'plan_id', p.plan_id));
  return 'applied';
end;
$function$;
