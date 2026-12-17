-- F18-12 (A-05's follow-up; Muheez's decision, #27, 15 Dec): two checkouts open at once, both paid.
-- She leaves an old Paystack window open, pays in a new one, then pays the old one too.
--
-- Before: both gave a month, so she was charged twice and paid up twice as far ahead, unflagged unless
-- the two were within a day. Now both are recorded as paid, only the first gives its month, and the
-- second gets one audit row, payment.duplicate, which Admin > Payments shows as "refund it by hand".
-- Nothing is refunded by itself and the member isn't messaged.
--   * Refunding a flagged payment no longer takes a month back: it never gave one. The same now goes
--     for F18-11's payment.after_cancel, which could cost a member who had rejoined her new month.
--   * If the first one is refunded instead (or charged back), she has still paid once: the month stays
--     and the second payment stops being flagged.
--   * The nightly check lists it until one of the two is refunded, even when they were paid days apart.
-- The four functions are otherwise as they were in 20270221310000, 20270221230000, 20270221245000 and
-- 20270221330000. Their grants are unchanged.

-- Whether a paid membership payment was flagged instead of giving a month (F18-11, F18-12).
create function private.gave_no_month(p_payment uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.audit_log a
                  where a.target_id = p_payment and a.action in ('payment.after_cancel', 'payment.duplicate'))
     and not exists (select 1 from public.audit_log a where a.target_id = p_payment and a.action = 'payment.duplicate_kept')
$$;
revoke execute on function private.gave_no_month(uuid) from public, anon, authenticated;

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
  v_first public.payments;
begin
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
    -- F18-12: the second of two checkouts open at once; it gave no month. Refund it by hand.
    'duplicate', exists (select from public.audit_log a where a.space_id = p_space and a.target_id = p.id and a.action = 'payment.duplicate')
                 and private.gave_no_month(p.id),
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

create or replace function public.reconcile_payments(p_from timestamptz, p_to timestamptz, p_paystack jsonb)
returns public.payment_reconciliations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.payment_reconciliations;
begin
  if p_to <= p_from then raise exception 'bad_window' using errcode = '22023'; end if;

  insert into public.payment_reconciliations (window_from, window_to, paystack_count, wmt_count,
                                              missing_in_wmt, missing_in_paystack, amount_mismatch, status_mismatch,
                                              possible_duplicate, ok)
  with t as (
    -- Every transaction Paystack listed for the window, whatever its status.
    -- Once each: a payment made while we page through the list can push one onto the next page too.
    select distinct on (x ->> 'reference')
           x ->> 'reference' as reference, lower(coalesce(x ->> 'status', '')) as status, (x ->> 'amount')::bigint as amount_kobo,
           upper(coalesce(x ->> 'currency', 'NGN')) as currency, nullif(x ->> 'paid_at', '')::timestamptz as paid_at
      from jsonb_array_elements(coalesce(p_paystack, '[]')) x
     where coalesce(x ->> 'reference', '') <> ''
     order by x ->> 'reference', (lower(coalesce(x ->> 'status', '')) = 'success') desc
  ), k as (
    select * from t where status = 'success'
  ), w as (
    select p.reference, p.amount_kobo, p.currency, p.paid_at, p.space_id, p.user_id
      from public.payments p
     where p.status = 'success' and not p.recorded_manually and p.paid_at >= p_from and p.paid_at < p_to
  ), c as (
    -- Ours to check for a status difference: those Paystack listed, and those we say were paid in the window.
    select p.id, p.reference, p.status, p.invoice_id
      from public.payments p where p.reference in (select t.reference from t)
    union
    select p.id, p.reference, p.status, p.invoice_id
      from public.payments p
     where p.status = 'success' and not p.recorded_manually and p.paid_at >= p_from and p.paid_at < p_to
  ), s as (
    select c.reference, ps.status as paystack_status, c.status::text as wmt_status, i.status as invoice_status
      from c
      left join lateral (select t.status from t where t.reference = c.reference
                          order by (t.status = 'success') desc limit 1) ps on true
      left join public.invoices i on i.id = c.invoice_id
     where (ps.status is not null and c.status = 'success' and ps.status <> 'success')
        or (ps.status = 'success' and c.status in ('failed', 'abandoned', 'reversed'))
        or (c.status = 'success' and i.id is not null and i.status <> 'paid')
  ), d as (
    -- A member who may have paid twice. The rule for "twice" stays in one place: the flag a second
    -- membership payment within a day gets when it succeeds (payment.possible_double). Gone once
    -- either payment is refunded. Two payments for one invoice are always a duplicate, and so is one
    -- flagged because two checkouts were open at once (F18-12), however far apart they were paid.
    select p.reference, p.amount_kobo, p.paid_at, o.reference as other_reference
      from public.payments p
      cross join lateral (
        select q.reference from public.payments q
         where q.space_id = p.space_id and q.user_id = p.user_id and q.id <> p.id and q.status = 'success'
           and ((q.invoice_id = p.invoice_id and (q.paid_at, q.id) < (p.paid_at, p.id))
             or (p.kind = 'membership' and q.kind = 'membership' and q.paid_at > p.paid_at - interval '1 day'
                 and exists (select 1 from public.audit_log a
                              where a.space_id = p.space_id and a.target_id = p.id and a.action = 'payment.possible_double'))
             or exists (select 1 from public.audit_log a
                         where a.space_id = p.space_id and a.target_id = p.id and a.action = 'payment.duplicate'
                           and a.details ->> 'other_reference' = q.reference))
         order by (q.invoice_id = p.invoice_id) desc nulls last, abs(extract(epoch from q.paid_at - p.paid_at)), q.id limit 1
      ) o
     where p.status = 'success'
       -- Paid in the window, or paid earlier and only recorded in it (a webhook that came late).
       and ((p.paid_at >= p_from and p.paid_at < p_to) or (p.verified_at >= p_from and p.verified_at < p_to))
  )
  select p_from, p_to,
         (select count(*) from k), (select count(*) from w),
         -- Paystack says paid; we never had it, or ours is still pending (looked up over all time).
         coalesce((select jsonb_agg(jsonb_build_object('reference', k.reference, 'amount_kobo', k.amount_kobo, 'paid_at', k.paid_at,
                                                       'our_status', p.status) order by k.paid_at, k.reference)
                     from k left join public.payments p on p.reference = k.reference
                    where p.id is null or p.status = 'pending'), '[]'),
         -- We say paid in the window; Paystack has no transaction with that reference at all.
         coalesce((select jsonb_agg(jsonb_build_object('reference', w.reference, 'amount_kobo', w.amount_kobo, 'paid_at', w.paid_at,
                                                       'space_id', w.space_id, 'user_id', w.user_id) order by w.paid_at, w.reference)
                     from w where not exists (select 1 from t where t.reference = w.reference)), '[]'),
         coalesce((select jsonb_agg(jsonb_build_object('reference', k.reference, 'paystack_kobo', k.amount_kobo, 'wmt_kobo', p.amount_kobo,
                                                       'paystack_currency', k.currency, 'wmt_currency', p.currency) order by k.reference)
                     from k join public.payments p on p.reference = k.reference and p.status = 'success'
                    where p.amount_kobo <> k.amount_kobo or p.currency <> k.currency), '[]'),
         coalesce((select jsonb_agg(jsonb_build_object('reference', s.reference, 'paystack_status', s.paystack_status,
                                                       'wmt_status', s.wmt_status, 'invoice_status', s.invoice_status) order by s.reference)
                     from s), '[]'),
         coalesce((select jsonb_agg(jsonb_build_object('reference', d.reference, 'amount_kobo', d.amount_kobo, 'paid_at', d.paid_at,
                                                       'other_reference', d.other_reference) order by d.paid_at, d.reference)
                     from d), '[]'),
         false
  returning * into v_row;

  update public.payment_reconciliations
     set ok = (missing_in_wmt = '[]'::jsonb and missing_in_paystack = '[]'::jsonb and amount_mismatch = '[]'::jsonb
               and status_mismatch = '[]'::jsonb and possible_duplicate = '[]'::jsonb)
   where id = v_row.id
  returning * into v_row;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  select null, null, 'payments.reconciled', 'payment_reconciliations', v_row.id,
         jsonb_build_object('ok', v_row.ok, 'missing_in_wmt', jsonb_array_length(v_row.missing_in_wmt),
                            'missing_in_paystack', jsonb_array_length(v_row.missing_in_paystack),
                            'amount_mismatch', jsonb_array_length(v_row.amount_mismatch),
                            'status_mismatch', jsonb_array_length(v_row.status_mismatch),
                            'possible_duplicate', jsonb_array_length(v_row.possible_duplicate));
  return v_row;
end;
$$;
