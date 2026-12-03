-- PAY-03: the Paystack webhook, processed once (01 Engineering Design 8.3).
--
-- The payments Worker (workers/payments) checks Paystack's signature, stores the raw event here
-- (one row per event and reference, so a replay is recognised), replies 200 at once, then verifies
-- the transaction with Paystack and applies it. Applying a successful payment, once:
--   - the payment is marked success, verified, with Paystack's id, channel, fees and time;
--   - the amount and currency must match ours exactly, or nothing changes ('mismatch', for the
--     admin report, PAY-05);
--   - the member's Paystack customer and a reusable card authorization are saved (never a card
--     number; the authorization code is never readable through the API, PAY-01);
--   - the invoice is paid and the membership is active for one more period from the later of the
--     payment time and the end of the current period (renewals proper are PAY-04).
-- These functions are for the Worker only (service role).

-- Retries (review on #41): a verify that fails for a passing reason (Paystack or the network down)
-- must not leave a paid member inactive. A result is final when it's applied, already, mismatch,
-- ignored or unknown; anything else is retried, on a replay from Paystack or by the Worker's sweep
-- every 5 minutes, up to 5 attempts. retry_after doubles as a 2-minute claim, so two deliveries
-- never process the same event at once.
alter table public.webhook_events
  add column attempts    smallint not null default 0,
  add column result      text,
  add column retry_after timestamptz;
create index webhook_events_retry_idx on public.webhook_events (retry_after)
  where processed_at is null and signature_ok;

create function private.webhook_final(p_result text)
returns boolean
language sql
immutable
set search_path = ''
as $$ select coalesce(p_result in ('applied', 'already', 'mismatch', 'ignored', 'unknown'), false) $$;

-- Stores a signed webhook event once (unsigned ones never reach the database). is_new is false for
-- a replay; process says whether this delivery should process it now: a new event, or a replay of
-- one whose earlier attempt didn't finish, when nobody else is on it.
create function public.record_webhook_event(p_event text, p_key text, p_signature_ok boolean, p_payload jsonb)
returns table (id uuid, is_new boolean, process boolean)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_id uuid;
begin
  insert into public.webhook_events (event, event_key, signature_ok, payload, retry_after)
  values (p_event, p_key, p_signature_ok, p_payload, now() + interval '2 minutes')
  on conflict (provider, event_key) do nothing
  returning public.webhook_events.id into v_id;
  if v_id is not null then
    id := v_id; is_new := true; process := p_signature_ok;
    return next;
    return;
  end if;
  is_new := false;
  update public.webhook_events w set retry_after = now() + interval '2 minutes'
   where w.provider = 'paystack' and w.event_key = p_key and w.signature_ok
     and not private.webhook_final(w.result) and w.attempts < 5
     and (w.retry_after is null or w.retry_after <= now())
  returning w.id into v_id;
  if v_id is not null then
    id := v_id; process := true;
  else
    select w.id into id from public.webhook_events w where w.provider = 'paystack' and w.event_key = p_key;
    process := false;
  end if;
  return next;
end;
$$;

-- Records an attempt's result: final results close the event; others are retried in 5 minutes.
create function public.mark_webhook_event(p_id uuid, p_result text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.webhook_events
     set attempts = attempts + 1,
         result = p_result,
         processed_at = case when private.webhook_final(p_result) then now() end,
         retry_after = case when private.webhook_final(p_result) then null else now() + interval '5 minutes' end,
         error = case when p_result in ('applied', 'already', 'ignored') then null else p_result end
   where id = p_id
$$;

-- The Worker's sweep (every 5 minutes): signed charge.success events whose last attempt didn't
-- finish, due again, fewer than 5 attempts. Claims them for 2 minutes.
create function public.due_webhook_retries(p_limit integer default 20)
returns table (id uuid, event text, payload jsonb)
language sql
security definer
set search_path = ''
as $$
  with due as (
    select w.id from public.webhook_events w
     where w.processed_at is null and w.signature_ok and w.event = 'charge.success'
       and not private.webhook_final(w.result) and w.attempts < 5 and w.retry_after <= now()
     order by w.retry_after
     limit least(greatest(p_limit, 1), 100)
       for update skip locked
  )
  update public.webhook_events w set retry_after = now() + interval '2 minutes'
    from due where w.id = due.id
  returning w.id, w.event, w.payload
$$;

-- Applies a payment Paystack has verified (the data object of GET /transaction/verify/:reference).
-- Returns 'applied', 'already' (done before), 'mismatch' (amount, currency or status differ) or
-- 'unknown' (not our reference).
create function public.apply_payment_success(p_reference text, p_verified jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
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
        update public.invoices set subscription_id = v_sub.id, period_start = v_start,
               period_end = v_start + make_interval(months => coalesce(v_plan.interval_months, 1))
         where id = p.invoice_id and subscription_id is null;
      end if;
    end if;
  end if;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p.space_id, null, 'payment.succeeded', 'payments', p.id,
          jsonb_build_object('reference', p_reference, 'amount_kobo', p.amount_kobo, 'channel', v_channel));
  return 'applied';
end;
$$;

revoke execute on function public.record_webhook_event(text, text, boolean, jsonb), public.mark_webhook_event(uuid, text),
  public.apply_payment_success(text, jsonb), public.due_webhook_retries(integer) from public, anon, authenticated;
grant execute on function public.record_webhook_event(text, text, boolean, jsonb), public.mark_webhook_event(uuid, text),
  public.apply_payment_success(text, jsonb), public.due_webhook_retries(integer) to service_role;
revoke execute on function private.webhook_final(text) from public, anon, authenticated;
