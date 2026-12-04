-- PAY-02: join and pay (07 C19, 01 Engineering Design 8.3). The payments Worker starts a Paystack
-- payment for a signed-in member: it checks their sign-in, calls begin_membership_payment (this
-- file) to open an invoice and a pending payment with our own reference, then asks Paystack to
-- initialize the transaction and hands the access code to Paystack Popup in the app. Nothing is
-- granted here: membership starts only when the verified webhook applies the payment (PAY-03,
-- apply_payment_success). Closing the popup early leaves a pending payment that never counts.
--
-- Only the Worker (service role) may call it; members never can, so they can't make references.

create function public.begin_membership_payment(p_space uuid, p_user uuid, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan public.member_plans;
  v_sub public.subscriptions;
  v_invoice uuid;
  v_payment uuid;
  v_reference text := 'wmt_' || replace(gen_random_uuid()::text, '-', '');
  v_now timestamptz := private.rules_now();
begin
  if p_user is null or not exists (select 1 from public.memberships
                                     where space_id = p_space and user_id = p_user and status = 'active') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if coalesce(btrim(p_email), '') = '' then raise exception 'no_email' using errcode = '22023'; end if;

  select * into v_plan from public.member_plans where space_id = p_space and active order by created_at limit 1;
  if v_plan.id is null or v_plan.amount_kobo <= 0 then raise exception 'no_plan' using errcode = 'P0001'; end if;

  -- Already paid for more than a week ahead: nothing to pay now (renewals come from the card, PAY-04).
  select * into v_sub from public.subscriptions
   where space_id = p_space and user_id = p_user and status not in ('cancelled', 'ended')
   order by created_at desc limit 1;
  if v_sub.status = 'active' and v_sub.current_period_end > v_now + interval '7 days' then
    raise exception 'already_paid' using errcode = 'P0001';
  end if;

  insert into public.billing_customers as c (space_id, user_id, email)
  values (p_space, p_user, btrim(p_email))
  on conflict (space_id, user_id) do update set email = excluded.email;

  insert into public.invoices (space_id, user_id, subscription_id, kind, amount_kobo, currency, status, due_at)
  values (p_space, p_user, v_sub.id, 'membership', v_plan.amount_kobo, v_plan.currency, 'open', v_now)
  returning id into v_invoice;

  insert into public.payments (space_id, user_id, invoice_id, reference, amount_kobo, currency, kind, status)
  values (p_space, p_user, v_invoice, v_reference, v_plan.amount_kobo, v_plan.currency, 'membership', 'pending')
  returning id into v_payment;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, p_user, 'payment.started', 'payments', v_payment,
          jsonb_build_object('reference', v_reference, 'amount_kobo', v_plan.amount_kobo));

  return jsonb_build_object('payment_id', v_payment, 'reference', v_reference,
                            'amount_kobo', v_plan.amount_kobo, 'currency', v_plan.currency);
end;
$$;

revoke execute on function public.begin_membership_payment(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.begin_membership_payment(uuid, uuid, text) to service_role;

-- If Paystack won't start the payment, the Worker marks it abandoned (and its invoice void).
create function public.abandon_payment(p_reference text, p_reason text)
returns void
language sql
security definer
set search_path = ''
as $$
  with p as (
    update public.payments set status = 'abandoned', gateway_response = left(p_reason, 200)
     where reference = p_reference and status = 'pending'
    returning invoice_id
  )
  update public.invoices i set status = 'void' from p where i.id = p.invoice_id and i.status = 'open';
$$;

revoke execute on function public.abandon_payment(text, text) from public, anon, authenticated;
grant execute on function public.abandon_payment(text, text) to service_role;
