-- PAY-08 (part 2): refunds, chargebacks and double payments (01 Engineering Design 8.3).
--
-- * A refund or a lost chargeback, once Paystack shows the transaction reversed, is applied by
--   apply_payment_reversal (service role only; the payments Worker calls it from the verified
--   refund.processed and charge.dispute.resolve webhooks): a refunds row, the payment reversed
--   when fully refunded, and for a membership the month it paid for is taken back. If that month
--   is the current one the membership goes past_due with the usual 5 days' grace (DEC-20), so the
--   member can pay again; it never leaves a paid member without access while another payment
--   covers them. Idempotent: the same refund twice changes nothing.
-- * An opened dispute is recorded for owners and admins (A-03 shows it); nothing changes until it
--   is resolved.
-- * A double payment (a second successful membership payment by the same member within a day)
--   is flagged for an admin to refund (A-03). The member keeps the extra month meanwhile.

create function public.apply_payment_reversal(p_reference text, p_kind text, p_amount_kobo bigint, p_refund_id bigint default null)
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
        update public.subscriptions
           set current_period_end = greatest(private.rules_now(), v_sub.current_period_end - make_interval(months => v_months)),
               next_charge_at = greatest(private.rules_now(), v_sub.current_period_end - make_interval(months => v_months))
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

-- An opened (or reminded) dispute: recorded for owners and admins, once per state.
create function public.record_payment_dispute(p_reference text, p_status text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.payments;
begin
  select * into p from public.payments where reference = p_reference;
  if p.id is null then return 'unknown'; end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p.space_id, null, 'payment.dispute', 'payments', p.id,
          jsonb_build_object('reference', p_reference, 'status', left(coalesce(p_status, ''), 60)));
  return 'applied';
end;
$$;

revoke execute on function public.apply_payment_reversal(text, text, bigint, bigint), public.record_payment_dispute(text, text)
  from public, anon, authenticated;
grant execute on function public.apply_payment_reversal(text, text, bigint, bigint), public.record_payment_dispute(text, text)
  to service_role;

-- A second successful membership payment within a day: flagged for an admin to refund.
create function private.flag_double_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'success' and old.status is distinct from 'success' and new.kind = 'membership'
     and exists (select 1 from public.payments o
                  where o.space_id = new.space_id and o.user_id = new.user_id and o.id <> new.id and o.kind = 'membership'
                    and o.status = 'success' and o.paid_at > coalesce(new.paid_at, private.rules_now()) - interval '1 day') then
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (new.space_id, null, 'payment.possible_double', 'payments', new.id,
            jsonb_build_object('reference', new.reference, 'amount_kobo', new.amount_kobo));
  end if;
  return null;
end;
$$;
create trigger payments_flag_double after update of status on public.payments
  for each row execute function private.flag_double_payment();
revoke execute on function private.flag_double_payment() from public, anon, authenticated;
