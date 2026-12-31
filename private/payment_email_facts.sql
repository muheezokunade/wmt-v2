-- private.payment_email_facts(p_payment uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222997595_payment_email.sql

CREATE OR REPLACE FUNCTION private.payment_email_facts(p_payment uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  p public.payments;
  i public.invoices;
  s public.subscriptions;
  v_card public.payment_methods;   -- the card this payment was made with
  v_next_card public.payment_methods;
  v_plan public.member_plans;
  v_now timestamptz := private.rules_now();
  v_tz text;
  v_lock time;
  v_due timestamp;
  v_name text;
  v_email text;
  v_last date;
  v_out jsonb;
begin
  select * into p from public.payments where id = p_payment;
  if p.id is null or p.user_id is null then return '{"skip":"gone"}'; end if;
  if p.status <> 'success' then return '{"skip":"refunded"}'; end if;
  -- A second checkout, or one that came after cancelling.
  if p.kind <> 'membership' or private.gave_no_month(p.id) then return '{"skip":"no_time"}'; end if;
  select * into i from public.invoices where id = p.invoice_id;
  if i.period_start is null or i.period_end is null then return '{"skip":"no_time"}'; end if;
  if exists (select 1 from public.profiles where id = p.user_id and deletion_requested_at is not null) then return '{"skip":"leaving"}'; end if;
  select nullif(btrim(x.first_name), ''), u.email into v_name, v_email
    from public.profiles x join auth.users u on u.id = x.id where x.id = p.user_id;
  if v_email is null or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+$' then return '{"skip":"no_address"}'; end if;
  if not exists (select 1 from public.memberships m where m.space_id = p.space_id and m.user_id = p.user_id and m.status = 'active') then
    return '{"skip":"away"}';
  end if;
  if private.pays_no_fee(p.space_id, p.user_id) then return '{"skip":"no_fee"}'; end if;
  -- The membership the page shows (fetchMembershipNow): the latest that hasn't ended.
  select * into s from public.subscriptions where space_id = p.space_id and user_id = p.user_id and status <> 'ended'
   order by created_at desc limit 1;
  if s.id is null or s.status not in ('active', 'cancelled') or s.current_period_end is null or s.current_period_end <= v_now then
    return '{"skip":"not_current"}';
  end if;

  v_tz := private.member_time_zone(p.space_id, p.user_id);
  v_lock := coalesce((select lock_time from public.space_settings where space_id = p.space_id), time '23:00');
  v_last := private.payment_email_last_day(p.space_id, p.user_id, s.current_period_end);
  select * into v_card from public.payment_methods where id = p.payment_method_id;
  v_out := jsonb_build_object(
    'email', v_email, 'name', v_name,
    'amount_kobo', p.amount_kobo, 'currency', p.currency,
    -- As apply_payment_success: a payment with no plan bought one month.
    'months', coalesce((select interval_months from public.member_plans where id = p.plan_id), 1),
    'paid_on', (coalesce(p.paid_at, p.verified_at) at time zone v_tz)::date,
    'channel', p.channel, 'by_hand', p.recorded_manually,
    'card', case when p.channel = 'card' and v_card.last4 is not null
                 then jsonb_build_object('brand', nullif(btrim(v_card.card_brand), ''), 'last4', v_card.last4) end,
    'from', private.payment_email_last_day(p.space_id, p.user_id, i.period_start) + 1,
    'to', private.payment_email_last_day(p.space_id, p.user_id, i.period_end),
    'paid_up_to', v_last,
    -- Paid before their first check-in: the free days, and every date after them, start with it (start_kept_free_days).
    'free_days_waiting', case when s.free_waits then
      (select trial_days from public.member_plans where space_id = p.space_id and active order by created_at desc limit 1) end);

  if s.status = 'cancelled' or s.cancel_at_period_end or s.next_charge_at is null then
    -- Never a day that has passed (accessTo).
    return v_out || jsonb_build_object('ends_on', greatest(v_last, (v_now at time zone v_tz)::date));
  end if;

  -- What claim_renewals would charge: a longer plan they've chosen starts with the next payment, while longer plans are on.
  select * into v_plan from public.member_plans
   where id = coalesce(case when public.feature_enabled('long_plans', s.space_id) then s.next_plan_id end, s.plan_id);
  -- And what it would charge it to. An expired card counts as none: a card works to the end of its month, which is the member's
  -- own midnight. (cardExpiry on the page counts in UTC, so a payment due as the 1st begins in Lagos misses it by an hour.)
  select m.* into v_next_card from public.payment_methods m join public.billing_customers c on c.id = m.customer_id
   where m.id = s.payment_method_id and m.reusable and m.disabled_at is null and c.email <> ''
     and (m.exp_month is null or m.exp_year is null
          or make_timestamp(m.exp_year, m.exp_month, 1, 0, 0, 0) + interval '1 month' > greatest(s.next_charge_at, v_now) at time zone v_tz);
  v_due := s.next_charge_at at time zone v_tz;
  return v_out || jsonb_build_object('next', jsonb_build_object(
    'on', v_due::date,
    -- PAID-UP-TO: due at the lock, the hour is said, so it isn't read as paying again for a day already paid (dueOn).
    'at', case when date_trunc('minute', v_due)::time = date_trunc('minute', v_lock) then to_char(v_lock, 'HH24:MI') end,
    'amount_kobo', v_plan.amount_kobo, 'currency', v_plan.currency, 'months', v_plan.interval_months,
    'new_plan', v_plan.id <> s.plan_id,
    -- The group's own days to pay, from the one place that sets them.
    'days', (private.fee_deadline(s.space_id, s.user_id, s.next_charge_at) at time zone v_tz)::date - v_due::date
            - case when v_lock <= time '02:00' then 1 else 0 end,
    'card', case when v_next_card.id is not null
                 then jsonb_build_object('brand', nullif(btrim(v_next_card.card_brand), ''), 'last4', v_next_card.last4) end));
end;
$function$;
