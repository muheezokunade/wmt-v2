-- F18-11 (F-18 review, #271; Muheez's decision on #27, 15 Dec): a renewal payment landing as or
-- after a member cancels was lost to her.
--
-- 1. Race: cancel_membership quoted without locking the subscription. A renewal applied at the same
--    moment paid her a month further, but the cancel kept the old quote and access date, so she
--    left on the old date having paid for the next month.
-- 2. No race: a bank transfer begun before she cancelled cleared after it. apply_payment_success
--    found no live subscription and started a new one, while end_cancelled_memberships still set
--    her membership to 'left' on the old date.
--
-- Fix (as decided): a cancel locks her subscription and is refused while a membership payment is
-- in progress (payment_in_progress: "finish or close your payment first"). A payment begun before
-- a cancel that still arrives after it never restarts the membership: it stays paid, is audited as
-- payment.after_cancel, and the admin payments view flags it (after_cancel) for a refund by hand.
-- No automatic refund and no message to the member. Built on #414's apply_payment_success (F18-09),
-- so this merges after it. Grants are kept by create or replace.

create or replace function public.cancel_membership(p_space uuid, p_expected_kobo bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  q jsonb;
  v_sub uuid;
  v_exit uuid;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('cancel_membership'), hashtext(v_user::text || p_space::text));
  -- F18-11: one at a time with her payments. Lock her live subscription (a payment being applied
  -- holds it), then refuse while a membership payment is in progress: the quote below is then
  -- always today's, and no payment can land on a membership she has just cancelled.
  perform 1 from public.subscriptions where space_id = p_space and user_id = v_user and status not in ('cancelled', 'ended') for update;
  if exists (select 1 from public.payments x
              where x.space_id = p_space and x.user_id = v_user and x.kind = 'membership' and x.status = 'pending'
                and x.created_at > private.rules_now() - case when x.reference like 'wmt\_r%' then interval '1 day' else interval '1 hour' end) then
    raise exception 'payment_in_progress' using errcode = 'P0001';
  end if;
  q := private.exit_quote(p_space, v_user);
  if q is null then raise exception 'nothing_to_cancel' using errcode = 'P0001'; end if;
  -- An unpaid renewal is paid or settled with an admin first; there is no period left to run.
  if q ->> 'status' in ('past_due', 'blocked', 'paused') then raise exception 'not_cancellable' using errcode = 'P0001'; end if;
  if (q ->> 'amount_kobo')::bigint <> p_expected_kobo then raise exception 'quote_changed' using errcode = 'P0001'; end if;
  v_sub := (q ->> 'subscription_id')::uuid;

  update public.subscriptions
     set status = 'cancelled', cancel_at_period_end = true, cancelled_at = private.rules_now(), next_charge_at = null
   where id = v_sub;
  insert into public.membership_exits (space_id, user_id, subscription_id, cancelled_at, access_until, in_trial,
                                       days_remaining, amount_kobo, voice_notes)
  values (p_space, v_user, v_sub, private.rules_now(), (q ->> 'access_until')::timestamptz, (q ->> 'in_trial')::boolean,
          (q ->> 'days_remaining')::integer, (q ->> 'amount_kobo')::bigint, (q ->> 'voice_notes')::integer)
  returning id into v_exit;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_user, 'subscription.cancelled', 'subscriptions', v_sub,
          q - 'subscription_id' - 'status' || jsonb_build_object('exit_id', v_exit));
  return q - 'subscription_id' || jsonb_build_object('exit_id', v_exit);
end;
$function$;

create or replace function public.apply_payment_success(p_reference text, p_verified jsonb)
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
begin
  select * into p from public.payments where reference = p_reference for update;
  if p.id is null then return 'unknown'; end if;
  if p.status = 'success' then return 'already'; end if;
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
    on conflict (authorization_code) do update set is_default = true, disabled_at = null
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
    if v_sub.id is null and v_cancelled.id is not null then
      insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
      values (p.space_id, null, 'payment.after_cancel', 'payments', p.id,
              jsonb_build_object('reference', p_reference, 'amount_kobo', p.amount_kobo, 'cancelled_at', v_cancelled.cancelled_at));
    elsif v_sub.id is null then
      select * into v_plan from public.member_plans where space_id = p.space_id and active order by created_at limit 1;
      if v_plan.id is not null then
        insert into public.subscriptions (space_id, user_id, plan_id, status) values (p.space_id, p.user_id, v_plan.id, 'active')
        returning * into v_sub;
      end if;
    else
      select * into v_plan from public.member_plans where id = v_sub.plan_id;
    end if;
    if v_sub.id is not null then
      v_start := greatest(v_paid_at, coalesce(v_sub.current_period_end, v_paid_at));
      update public.subscriptions
         set status = 'active', current_period_start = v_start,
             current_period_end = v_start + make_interval(months => coalesce(v_plan.interval_months, 1)),
             next_charge_at = v_start + make_interval(months => coalesce(v_plan.interval_months, 1)),
             failed_attempts = 0, grace_ends_at = null, trial_ends_at = null,
             payment_method_id = coalesce(v_method, payment_method_id)
       where id = v_sub.id;
      if p.invoice_id is not null then
        -- F18-09: record the period this payment bought on its invoice, whether or not the invoice
        -- already named the subscription (checkout during a trial, card renewals).
        update public.invoices set subscription_id = v_sub.id, period_start = v_start,
               period_end = v_start + make_interval(months => coalesce(v_plan.interval_months, 1))
         where id = p.invoice_id and period_start is null;
      end if;
    end if;
  end if;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p.space_id, null, 'payment.succeeded', 'payments', p.id,
          jsonb_build_object('reference', p_reference, 'amount_kobo', p.amount_kobo, 'channel', v_channel));
  return 'applied';
end;
$function$;

create or replace function public.admin_payment_overview(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_members jsonb; v_payments jsonb; v_exits jsonb;
begin
  perform private.require_admin(p_space);
  select coalesce(jsonb_agg(jsonb_build_object('id', m.user_id, 'name', coalesce(nullif(p.first_name, ''), 'Member'),
    'membership', m.status, 'subscription', s.status, 'paid_until', s.current_period_end, 'next_payment', s.next_charge_at)
    order by p.first_name, m.user_id), '[]') into v_members
  from public.memberships m join public.profiles p on p.id = m.user_id
  left join lateral (
    select ss.status, ss.current_period_end, ss.next_charge_at from public.subscriptions ss
    where ss.space_id = m.space_id and ss.user_id = m.user_id
    order by (ss.status not in ('ended', 'cancelled')) desc, ss.created_at desc limit 1
  ) s on true where m.space_id = p_space;

  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'user', p.user_id, 'reference', p.reference,
    'amount', p.amount_kobo, 'currency', p.currency, 'kind', p.kind, 'status', p.status,
    'recorded_at', coalesce(p.paid_at, p.created_at), 'manual', p.recorded_manually,
    'refundable', p.paystack_id is not null and not p.recorded_manually and p.kind = 'membership' and p.status = 'success'
      and not exists (select from public.refunds f where f.payment_id = p.id and f.status = 'processed'),
    'refund', case when r.status = 'pending' and r.provider_status is null then 'reserved'
                   else coalesce(r.provider_status, r.status) end,
    'dispute', d.details->>'status',
    -- F18-11: paid after she cancelled; refund it by hand.
    'after_cancel', exists (select from public.audit_log a where a.space_id = p_space and a.target_id = p.id and a.action = 'payment.after_cancel'),
    'possible_duplicate', exists (
      select from public.audit_log a where a.space_id = p_space and a.target_id = p.id and a.action = 'payment.possible_double'
    )) order by coalesce(p.paid_at, p.created_at) desc, p.id), '[]') into v_payments
  from public.payments p
  left join lateral (
    select fr.status, fr.provider_status from public.refunds fr
    where fr.space_id = p_space and fr.payment_id = p.id order by fr.created_at desc limit 1
  ) r on true
  left join lateral (
    select a.details from public.audit_log a
    where a.space_id = p_space and a.target_id = p.id and a.action = 'payment.dispute'
    order by a.created_at desc limit 1
  ) d on true where p.space_id = p_space;

  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'user', e.user_id, 'amount', e.amount_kobo,
    'days', e.days_remaining, 'voice_notes', e.voice_notes, 'settled_at', e.settled_at,
    'settlement', a.details->>'settlement') order by e.cancelled_at desc), '[]') into v_exits
  from public.membership_exits e left join lateral (
    select l.details from public.audit_log l where l.space_id = e.space_id and l.target_id = e.id
      and l.action = 'membership.exit_fee_settled' order by l.created_at desc limit 1
  ) a on true where e.space_id = p_space;

  return jsonb_build_object('members', v_members, 'payments', v_payments, 'exits', v_exits);
end $function$;
