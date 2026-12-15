-- F-05: keep the retained paid interval valid after reversing a consecutive payment.
create or replace function public.apply_payment_reversal(p_reference text, p_kind text, p_amount_kobo bigint, p_refund_id bigint default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.payments;
  v_sub public.subscriptions;
  v_months integer;
  v_amount bigint;
  v_paid_through timestamptz;
  v_retained_start timestamptz;
begin
  if p_kind not in ('refund', 'chargeback') then raise exception 'bad_kind' using errcode = '22023'; end if;
  select * into p from public.payments where reference = p_reference for update;
  if p.id is null then return 'unknown'; end if;
  if p.status = 'reversed' then return 'already'; end if;
  if p.status <> 'success' then return 'not_paid'; end if;
  v_amount := least(coalesce(nullif(p_amount_kobo, 0), p.amount_kobo), p.amount_kobo);

  insert into public.refunds (space_id, payment_id, amount_kobo, status, reason, paystack_refund_id, processed_at)
  values (p.space_id, p.id, v_amount, 'processed', p_kind, p_refund_id, private.rules_now());

  if v_amount >= p.amount_kobo then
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
          jsonb_build_object('reference', p_reference, 'amount_kobo', v_amount, 'full', v_amount >= p.amount_kobo));
  return 'applied';
end;
$$;
