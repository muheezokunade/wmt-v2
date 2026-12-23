-- TRIAL ONLY, not a migration: made and tested on a local copy of c4-nights b10239b3 with made-up people (Claude 6, #27, 23 Dec).
-- 1 A cancelled membership with days left can't be paid for again until it ends, by the member or by Mark paid.
-- 2 Nobody pays, or is marked paid, after asking for deletion. A payment that lands after they left, asked or were deleted is flagged for a refund and starts nothing.
-- 3 A refused card never wakes an ended membership.  4 Two first check-ins at once.  5 The nightly job never puts out someone with a live membership.  6 One Paystack customer in several groups.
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
  if exists (select 1 from public.memberships where space_id = p_space and user_id = p_user and role in ('owner', 'admin')) then
    raise exception 'exempt' using errcode = 'P0001';
  end if;
  perform 1 from public.profiles where id = p_user for share;
  if exists (select 1 from public.profiles where id = p_user and deletion_requested_at is not null) then raise exception 'deletion_requested' using errcode = 'P0001'; end if;
  if exists (select 1 from public.membership_exits x join public.subscriptions c on c.id = x.subscription_id and c.status = 'cancelled' where x.space_id = p_space and x.user_id = p_user and x.ended_at is null and x.access_until > private.rules_now()) then raise exception 'already_leaving' using errcode = 'P0001'; end if;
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
$function$
;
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
begin
  if not private.has_role(p_space, '{owner}') then raise exception 'owner_required' using errcode = '42501'; end if;
  if v_reference is null or v_reference !~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{5,99}$' then
    raise exception 'payment_reference_required' using errcode = '22023';
  end if;
  perform 1 from public.memberships where space_id = p_space and user_id = p_user and status = 'active' for no key update;
  if not found then raise exception 'member_unavailable' using errcode = '22023'; end if;
  select * into v_payment from public.payments where reference = v_reference;
  if found then
    if v_payment.recorded_manually and v_payment.space_id = p_space and v_payment.user_id = p_user then return; end if;
    raise exception 'payment_reference_in_use' using errcode = '22023';
  end if;

  select * into v_sub from public.subscriptions where space_id = p_space and user_id = p_user
    and status not in ('ended', 'cancelled') for update;
  perform 1 from public.profiles where id = p_user for share;
  if exists (select 1 from public.profiles where id = p_user and deletion_requested_at is not null) then raise exception 'member_unavailable' using errcode = '22023'; end if;
  if v_sub.cancel_at_period_end or exists (select 1 from public.membership_exits x join public.subscriptions c on c.id = x.subscription_id and c.status = 'cancelled' where x.space_id = p_space and x.user_id = p_user and x.ended_at is null and x.access_until > private.rules_now()) then raise exception 'membership_cancel_pending' using errcode = '22023'; end if;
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
    insert into public.subscriptions (space_id, user_id, plan_id, status)
    values (p_space, p_user, v_plan.id, 'active') returning * into v_sub;
  end if;
  v_start := greatest(v_now, v_sub.current_period_end, private.trial_end(v_sub));   -- FREE-DAYS
  v_end := v_start + make_interval(months => v_plan.interval_months);
  insert into public.invoices (space_id, user_id, subscription_id, amount_kobo, currency, period_start, period_end, status, due_at, paid_at, plan_id)
    values (p_space, p_user, v_sub.id, v_plan.amount_kobo, v_plan.currency, v_start, v_end, 'paid', v_now, v_now, v_plan.id)
    returning id into v_invoice;
  insert into public.payments (space_id, user_id, invoice_id, reference, amount_kobo, currency, status, channel,
    paid_at, verified_at, recorded_manually, plan_id)
    values (p_space, p_user, v_invoice, v_reference, v_plan.amount_kobo, v_plan.currency, 'success', 'other', v_now, v_now, true, v_plan.id)
    returning * into v_payment;
  update public.subscriptions set status = 'active', current_period_start = v_start, current_period_end = v_end,
    next_charge_at = v_end, failed_attempts = 0, grace_ends_at = null, trial_ends_at = null, free_until = case when private.trial_end(v_sub) > v_now then v_start else free_until end,
    plan_id = v_plan.id, next_plan_id = case when next_plan_id = v_plan.id then null else next_plan_id end where id = v_sub.id;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'payment.marked_paid', 'payments', v_payment.id,
    jsonb_build_object('member_id', p_user, 'reference', v_reference, 'amount_kobo', v_plan.amount_kobo));
end $function$
;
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
  perform 1 from public.profiles where id = (select user_id from public.payments where reference = p_reference) for share;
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
    if v_sub.id is null and (v_cancelled.id is not null
         or exists (select 1 from public.profiles where id = p.user_id and deletion_requested_at is not null)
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
        insert into public.subscriptions (space_id, user_id, plan_id, status) values (p.space_id, p.user_id, v_plan.id, 'active')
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
             failed_attempts = 0, grace_ends_at = null, trial_ends_at = null, free_until = case when private.trial_end(v_sub) > v_paid_at then v_start else free_until end,
             payment_method_id = coalesce(v_method, payment_method_id),
             -- PLANS-01: from this payment she is on the plan it paid for; a move it carried out is done.
             plan_id = case when p.plan_id is not null then v_plan.id else plan_id end,
             next_plan_id = case when p.plan_id is not null and next_plan_id = p.plan_id then null else next_plan_id end
       where id = v_sub.id;
      if p.invoice_id is not null then
        -- F18-09: record the period this payment bought on its invoice, whether or not the invoice
        -- already named the subscription (checkout during a trial, card renewals).
        update public.invoices set subscription_id = v_sub.id, period_start = v_start,
               period_end = v_start + make_interval(months => v_months)
         where id = p.invoice_id and period_start is null;
      end if;
    end if;
  end if;

  if p.kind = 'membership' and p.user_id is null then
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (p.space_id, null, 'payment.after_cancel', 'payments', p.id, jsonb_build_object('reference', p_reference, 'amount_kobo', p.amount_kobo));
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p.space_id, null, 'payment.succeeded', 'payments', p.id,
          jsonb_build_object('reference', p_reference, 'amount_kobo', p.amount_kobo, 'channel', v_channel, 'plan_id', p.plan_id));
  return 'applied';
end;
$function$
;
CREATE OR REPLACE FUNCTION private.renewal_missed(p_sub uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.subscriptions;
  v_due timestamptz;
begin
  select * into s from public.subscriptions where id = p_sub for update;
  if s.id is null or s.status in ('cancelled', 'ended') then return; end if;
  -- The due date is the first missed one (kept while retrying).
  v_due := coalesce(s.grace_ends_at - interval '5 days', s.next_charge_at, private.rules_now());
  update public.subscriptions
     set status = 'past_due',
         failed_attempts = least(s.failed_attempts + 1, 10),
         grace_ends_at = v_due + interval '5 days',
         next_charge_at = case s.failed_attempts when 0 then v_due + interval '1 day'
                                                 when 1 then v_due + interval '3 days' end
   where id = s.id;
  -- PAY-BETA-3: a member with no reusable card was already told by claim_renewals that she is due (with the price);
  -- "didn't go through" is only for a card that was tried and refused.
  if s.failed_attempts = 0 and p_reason not like 'no reusable card%' then
    perform private.queue_notification(s.space_id, s.user_id, 'system', 'Your membership payment didn''t go through',
      'Renew from Membership within 5 days to keep ticking.', '/you/membership', 'renewal-failed:' || s.id || ':' || v_due::date, true);
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (s.space_id, null, 'subscription.renewal_missed', 'subscriptions', s.id,
          jsonb_build_object('attempt', s.failed_attempts + 1, 'reason', left(p_reason, 200)));
end;
$function$
;
CREATE OR REPLACE FUNCTION private.start_trial()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_plan public.member_plans;
  v_today date;
begin
  if not new.done then return new; end if;
  -- Already has (or had) a membership of any kind: nothing to start.
  if exists (select 1 from public.subscriptions where space_id = new.space_id and user_id = new.owner_id) then return new; end if;
  -- Members only: the Space's owner and admins run it (asked on #27).
  if not exists (select 1 from public.memberships where space_id = new.space_id and user_id = new.owner_id
                    and status = 'active' and role = 'member') then
    return new;
  end if;
  -- Moved from the old app (MG-01): their membership comes with them, never a new trial.
  if exists (select 1 from migration.id_map where old_table = 'users' and new_id = new.owner_id) then return new; end if;
  -- A live tick (today or yesterday's open day), not history.
  v_today := private.member_date(new.space_id, new.owner_id);
  if new.day < v_today - 1 then return new; end if;
  select * into v_plan from public.member_plans where space_id = new.space_id and active order by created_at desc limit 1;
  if v_plan.id is null or v_plan.amount_kobo = 0 or v_plan.trial_days = 0 then return new; end if;

  insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at)
  values (new.space_id, new.owner_id, v_plan.id, 'trialing',
          private.lock_at(new.space_id, new.owner_id, new.day + v_plan.trial_days - 1))
  on conflict (space_id, user_id) where status not in ('cancelled', 'ended') do nothing;
  if not found then return new; end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (new.space_id, new.owner_id, 'subscription.trial_started', 'profiles', new.owner_id,
          jsonb_build_object('first_day', new.day, 'trial_days', v_plan.trial_days));
  return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION private.end_cancelled_memberships()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  e record;
  v_count integer := 0;
begin
  for e in
    select x.id, x.space_id, x.user_id, x.subscription_id, x.left_group
      from public.membership_exits x
      join public.subscriptions s on s.id = x.subscription_id and s.status = 'cancelled'
     where x.ended_at is null and x.access_until <= private.rules_now()
     for update of x
  loop
    update public.subscriptions set status = 'ended' where id = e.subscription_id;
    if exists (select 1 from public.subscriptions s where s.space_id = e.space_id and s.user_id = e.user_id and s.status not in ('cancelled', 'ended')) then
      null;
    elsif e.left_group then
      perform private.left_group(e.space_id, e.user_id);
    else
      update public.memberships set status = 'left', updated_at = now()
       where space_id = e.space_id and user_id = e.user_id and status = 'active' and role = 'member';
    end if;
    update public.membership_exits set ended_at = private.rules_now() where id = e.id;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (e.space_id, null, 'subscription.ended', 'subscriptions', e.subscription_id, jsonb_build_object('exit_id', e.id));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$
;
alter table public.billing_customers drop constraint billing_customers_paystack_customer_code_key, add unique (space_id, paystack_customer_code);