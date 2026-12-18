-- PLANS-01 (#27, Reviewer 18 Dec, Muheez's decision): 3, 6 and 12-month plans alongside the monthly plan, for 1 Jan.
--   * Switched off: platform_flags.long_plans, added here as off. Off, nobody can choose one and nothing changes for
--     anyone. An owner can set the prices while it's off, so it's ready.
--   * Monthly is unchanged and stays the default: it is still the Space's one active plan, made from
--     space_settings.membership_fee_kobo (F-20). A longer plan is "offered" instead of active, so every place that
--     takes the Space's plan (a trial, an import, a new member) still takes the monthly one.
--   * No refunds for leaving early: cancelling keeps access to the end of the paid period, as monthly (PAY-06). On a 3, 6
--     or 12-month plan there is no early-exit charge either (Muheez, 18 Dec, option B); monthly keeps DEC-23's.
--   * A member moves to a longer plan from her next payment: nothing is charged early and nothing is split.
--   * The free trial still comes first, whatever the plan. Her first payment is where she chooses.
--   * Prices change for new payments only: a member keeps paying her own plan's price (PAY-07).
--   * Every payment records the plan it was for, so a 12-month payment gives 12 months, and a refund or chargeback of
--     one takes 12 back, whatever plan she is on by then.

select private.allow_feature_flag('long_plans', 'PLANS-01: off until Muheez turns on 3, 6 and 12-month plans (1 Jan)');

alter table public.member_plans add column offered boolean not null default false;
alter table public.member_plans add constraint member_plans_offered
  check (not offered or (interval_months in (3, 6, 12) and not active));
-- One offer per length. Older offers stay as rows (offered = false) for the members still on them.
create unique index member_plans_one_offer on public.member_plans (space_id, interval_months) where offered;
comment on column public.member_plans.offered is
  'PLANS-01: a 3, 6 or 12-month plan a member can choose. The active plan is always the monthly one.';

alter table public.subscriptions add column next_plan_id uuid;
alter table public.subscriptions add constraint subscriptions_next_plan_fkey
  foreign key (next_plan_id, space_id) references public.member_plans (id, space_id);
comment on column public.subscriptions.next_plan_id is
  'PLANS-01: the longer plan she moves to. Her next payment charges it, and plan_id becomes it once paid.';
alter table public.invoices add column plan_id uuid;
alter table public.invoices add constraint invoices_plan_fkey foreign key (plan_id, space_id) references public.member_plans (id, space_id);
alter table public.payments add column plan_id uuid;
alter table public.payments add constraint payments_plan_fkey foreign key (plan_id, space_id) references public.member_plans (id, space_id);
comment on column public.payments.plan_id is 'PLANS-01: the plan this payment was for. Null only for a payment from no plan (counted as one month).';

-- Every membership payment and invoice before this was monthly. Record that plan on them, so that a refund or
-- chargeback of one takes back one month, whatever plan she is on by then (Claude 1's review of #533).
update public.invoices i
   set plan_id = coalesce(
         (select s.plan_id from public.subscriptions s where s.id = i.subscription_id),
         (select s.plan_id from public.subscriptions s where s.space_id = i.space_id and s.user_id = i.user_id order by s.created_at desc limit 1),
         (select m.id from public.member_plans m where m.space_id = i.space_id and m.active order by m.created_at limit 1))
 where i.kind = 'membership' and i.plan_id is null;
update public.payments p
   set plan_id = coalesce(
         (select i.plan_id from public.invoices i where i.id = p.invoice_id),
         (select s.plan_id from public.subscriptions s where s.space_id = p.space_id and s.user_id = p.user_id order by s.created_at desc limit 1),
         (select m.id from public.member_plans m where m.space_id = p.space_id and m.active order by m.created_at limit 1))
 where p.kind = 'membership' and p.plan_id is null;

-- WMT's prices (Muheez, 18 Dec), unseen while the flag is off: 3 months N13,500, 6 months N26,000, 12 months N50,000.
insert into public.member_plans (space_id, name, amount_kobo, currency, interval_months, trial_days, active, offered)
select p.space_id, p.name || ', ' || x.months || ' months', x.kobo, p.currency, x.months, p.trial_days, false, true
  from public.member_plans p
  join public.spaces s on s.id = p.space_id and s.slug = 'wmt'
  cross join (values (3, 1350000::bigint), (6, 2600000::bigint), (12, 5000000::bigint)) as x (months, kobo)
 where p.active and p.interval_months = 1
   and not exists (select 1 from public.member_plans o where o.space_id = p.space_id and o.offered);

-- The plans a member can choose here, and hers. Readable by members (member_plans already is); the flag says
-- whether the app offers them.
create function public.membership_plans(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_sub public.subscriptions;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into v_sub from public.subscriptions
   where space_id = p_space and user_id = v_user and status not in ('cancelled', 'ended')
   order by created_at desc limit 1;
  return jsonb_build_object(
    'on', public.feature_enabled('long_plans', p_space),
    'plans', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'months', p.interval_months, 'amount_kobo', p.amount_kobo,
                                                           'currency', p.currency) order by p.interval_months)
                         from public.member_plans p
                        where p.space_id = p_space and (p.active or p.offered) and p.amount_kobo > 0), '[]'::jsonb),
    'mine', (select jsonb_build_object('id', p.id, 'months', p.interval_months, 'amount_kobo', p.amount_kobo, 'currency', p.currency)
               from public.member_plans p where p.id = v_sub.plan_id),
    'next', (select jsonb_build_object('id', p.id, 'months', p.interval_months, 'amount_kobo', p.amount_kobo, 'currency', p.currency)
               from public.member_plans p where p.id = case when public.feature_enabled('long_plans', v_sub.space_id) then v_sub.next_plan_id end),
    -- Her first payment chooses the plan: before it (trial, or joining) she can pick any.
    'first_payment', v_sub.id is null or v_sub.current_period_end is null);
end;
$$;

-- The owner sets the 3, 6 and 12-month prices, or takes one off (amount null or 0). Monthly stays with the
-- Space's fee setting. A new price is a new row, so members already on the old one keep paying it.
-- p_plans: [{"months": 3, "amount_kobo": 1350000}, {"months": 12, "amount_kobo": null}, …]
create function public.save_member_plans(p_space uuid, p_plans jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_monthly public.member_plans;
  v_old public.member_plans;
  v_item jsonb;
  v_months integer;
  v_kobo bigint;
  v_changes jsonb := '[]'::jsonb;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.has_role(p_space, '{owner}') then raise exception 'owner_required' using errcode = '42501'; end if;
  if p_plans is null or jsonb_typeof(p_plans) <> 'array' or jsonb_array_length(p_plans) not between 1 and 3 then
    raise exception 'bad_plans' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('member_plans:' || p_space::text, 0));
  select * into v_monthly from public.member_plans where space_id = p_space and active order by created_at limit 1;
  if v_monthly.id is null or v_monthly.amount_kobo <= 0 then raise exception 'no_monthly_plan' using errcode = 'P0001'; end if;

  for v_item in select * from jsonb_array_elements(p_plans) loop
    if jsonb_typeof(v_item) <> 'object' or jsonb_typeof(v_item -> 'months') <> 'number'
       or (v_item ? 'amount_kobo' and jsonb_typeof(v_item -> 'amount_kobo') not in ('number', 'null')) then
      raise exception 'bad_plans' using errcode = '22023';
    end if;
    v_months := (v_item ->> 'months')::integer;
    v_kobo := nullif((v_item ->> 'amount_kobo')::numeric, 0)::bigint;
    if v_months not in (3, 6, 12) or (v_item ->> 'months')::numeric <> v_months then raise exception 'bad_plans' using errcode = '22023'; end if;
    -- Whole naira, and no more than paying monthly for the same months: a longer plan is a saving.
    if v_kobo is not null and (v_kobo < 100 or v_kobo % 100 <> 0 or v_kobo > v_monthly.amount_kobo * v_months) then
      raise exception 'bad_price' using errcode = '22023';
    end if;
    if v_changes @> jsonb_build_array(jsonb_build_object('months', v_months)) then raise exception 'bad_plans' using errcode = '22023'; end if;

    select * into v_old from public.member_plans where space_id = p_space and offered and interval_months = v_months;
    if v_old.amount_kobo is not distinct from v_kobo then
      v_changes := v_changes || jsonb_build_array(jsonb_build_object('months', v_months, 'unchanged', true));
      continue;
    end if;
    update public.member_plans set offered = false where id = v_old.id;
    if v_kobo is not null then
      insert into public.member_plans (space_id, name, amount_kobo, currency, interval_months, trial_days, active, offered)
      values (p_space, v_monthly.name || ', ' || v_months || ' months', v_kobo, v_monthly.currency, v_months, v_monthly.trial_days,
              false, true);
    end if;
    v_changes := v_changes || jsonb_build_array(jsonb_build_object('months', v_months, 'from_kobo', v_old.amount_kobo, 'to_kobo', v_kobo));
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (p_space, v_user, 'member_plan.saved', 'member_plans', v_old.id,
            jsonb_build_object('months', v_months, 'from_kobo', v_old.amount_kobo, 'to_kobo', v_kobo, 'currency', v_monthly.currency));
  end loop;
  return v_changes;
end;
$$;

-- The owner's history of plan changes (Admin → Payments → Plans).
create function public.member_plan_history(p_space uuid)
returns table (at timestamptz, actor_name text, months integer, from_kobo bigint, to_kobo bigint, currency text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.created_at, coalesce(nullif(btrim(pr.first_name), ''), 'Someone'), (a.details ->> 'months')::integer,
         (a.details ->> 'from_kobo')::bigint, (a.details ->> 'to_kobo')::bigint, a.details ->> 'currency'
    from public.audit_log a
    left join public.profiles pr on pr.id = a.actor_id
   where a.space_id = p_space and a.action = 'member_plan.saved' and private.has_role(p_space, '{owner,admin}')
   order by a.created_at desc
   limit 50
$$;

-- 1. Starting a payment ----------------------------------------------------------------------------------------
drop function public.begin_membership_payment(uuid, uuid, text);
create function public.begin_membership_payment(p_space uuid, p_user uuid, p_email text, p_plan uuid default null)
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
$$;

-- 2. A verified payment --------------------------------------------------------------------------------------------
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
  v_months integer;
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
      v_start := greatest(v_paid_at, coalesce(v_sub.current_period_end, v_paid_at));
      update public.subscriptions
         set status = 'active', current_period_start = v_start,
             current_period_end = v_start + make_interval(months => v_months),
             next_charge_at = v_start + make_interval(months => v_months),
             failed_attempts = 0, grace_ends_at = null, trial_ends_at = null,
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

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p.space_id, null, 'payment.succeeded', 'payments', p.id,
          jsonb_build_object('reference', p_reference, 'amount_kobo', p.amount_kobo, 'channel', v_channel, 'plan_id', p.plan_id));
  return 'applied';
end;
$function$;

-- 3. A refund or chargeback -----------------------------------------------------------------------------------------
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
        -- PLANS-01: the months this payment bought (12 for a 12-month plan), never the plan she is on now. A payment
        -- with no plan (none since this migration) counts as one month.
        v_months := coalesce((select interval_months from public.member_plans where id = p.plan_id), 1);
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

-- 4. Card renewals -------------------------------------------------------------------------------------------------
create or replace function public.claim_renewals(p_limit integer default 20)
returns table (subscription_id uuid, reference text, amount_kobo bigint, currency text, email text, authorization_code text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_invoice uuid;
  v_ref text;
begin
  for r in
    select s.id, s.space_id, s.user_id, s.payment_method_id, s.current_period_end, p.id as plan_id, p.amount_kobo, p.currency,
           m.authorization_code, m.reusable, m.disabled_at, c.email
      from public.subscriptions s
      -- PLANS-01: a move to a longer plan starts with this charge.
      -- Switched off, a move already chosen is ignored (Reviewer, 18 Dec): she renews on her own plan.
      join public.member_plans p on p.id = coalesce(case when public.feature_enabled('long_plans', s.space_id) then s.next_plan_id end, s.plan_id)
      left join public.payment_methods m on m.id = s.payment_method_id
      left join public.billing_customers c on c.space_id = s.space_id and c.user_id = s.user_id
     where s.status in ('active', 'past_due') and not s.cancel_at_period_end
       and s.next_charge_at is not null and s.next_charge_at <= private.rules_now()
       -- A charge we started is given a day; a Popup the member opened (and maybe closed) only an hour,
       -- so an abandoned Popup no longer holds up the renewal for a whole day (audit, 6 Dec).
       and not exists (select 1 from public.payments x
                        where x.space_id = s.space_id and x.user_id = s.user_id and x.kind = 'membership'
                          and x.status = 'pending'
                          and x.created_at > private.rules_now() - case when x.reference like 'wmt\_r%' then interval '1 day' else interval '1 hour' end)
     order by s.next_charge_at
     limit p_limit
     for update of s skip locked
  loop
    if r.authorization_code is null or not coalesce(r.reusable, false) or r.disabled_at is not null or r.email is null then
      -- Transfer or USSD payer: the renew link, and the same grace.
      perform private.queue_notification(r.space_id, r.user_id, 'system', 'Time to renew your membership',
        'Pay from Membership to keep ticking.', '/you/membership', 'renew-link:' || r.id || ':' || (r.current_period_end at time zone 'Africa/Lagos')::date, true);
      perform private.renewal_missed(r.id, 'no reusable card: renew link sent');
      continue;
    end if;
    v_ref := 'wmt_r' || replace(gen_random_uuid()::text, '-', '');
    insert into public.invoices (space_id, user_id, subscription_id, kind, amount_kobo, currency, status, due_at, plan_id)
    values (r.space_id, r.user_id, r.id, 'membership', r.amount_kobo, r.currency, 'open', private.rules_now(), r.plan_id)
    returning id into v_invoice;
    -- created_at on the rules clock, so "pending within a day" means the same thing in tests.
    insert into public.payments (space_id, user_id, invoice_id, reference, amount_kobo, currency, kind, status, payment_method_id, created_at, plan_id)
    values (r.space_id, r.user_id, v_invoice, v_ref, r.amount_kobo, r.currency, 'membership', 'pending', r.payment_method_id, private.rules_now(), r.plan_id);
    subscription_id := r.id; reference := v_ref; amount_kobo := r.amount_kobo; currency := r.currency;
    email := r.email; authorization_code := r.authorization_code;
    return next;
  end loop;
end;
$$;

-- 5. The reminder the day before ------------------------------------------------------------------------------------
create or replace function private.renewal_reminders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  n integer := 0;
  v_fee text;
begin
  for r in select s.*, p.amount_kobo, p.currency, m.last4,
                  private.member_time_zone(s.space_id, s.user_id) as tz,
                  (m.authorization_code is not null and coalesce(m.reusable, false) and m.disabled_at is null
                   and c.email is not null) as by_card
             from public.subscriptions s
             join public.member_plans p on p.id = coalesce(case when public.feature_enabled('long_plans', s.space_id) then s.next_plan_id end, s.plan_id)
             left join public.payment_methods m on m.id = s.payment_method_id
             left join public.billing_customers c on c.space_id = s.space_id and c.user_id = s.user_id
            where s.status = 'active' and not s.cancel_at_period_end and s.next_charge_at is not null
              and s.next_charge_at > private.rules_now() + interval '12 hours'
              and s.next_charge_at <= private.rules_now() + interval '36 hours' loop
    v_fee := private.money_text(r.amount_kobo, r.currency);
    if r.by_card then
      perform private.queue_notification(r.space_id, r.user_id, 'system', 'Your membership renews tomorrow',
        v_fee || ' from your card' || coalesce(' ending ' || r.last4, '') || '. To use another card, change it in Membership.',
        '/you/membership', 'renewal-reminder:' || r.id || ':' || (r.next_charge_at at time zone r.tz)::date);
    else
      perform private.queue_notification(r.space_id, r.user_id, 'system', 'Your membership is due tomorrow',
        'Pay ' || v_fee || ' from Membership to keep ticking.',
        '/you/membership', 'renewal-reminder:' || r.id || ':' || (r.next_charge_at at time zone r.tz)::date);
    end if;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- 6. An owner records a transfer -------------------------------------------------------------------------------------
drop function public.admin_mark_membership_paid(uuid, uuid, text);
-- p_expected_kobo: the amount the owner was shown ("This records N50,000 for 12 months"). If her plan has changed since,
-- it is refused, so a N5,000 transfer can't be recorded as a year (Claude 1's review of #533).
create function public.admin_mark_membership_paid(p_space uuid, p_user uuid, p_reference text, p_expected_kobo bigint default null)
returns void language plpgsql security definer set search_path = '' as $$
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
  if v_sub.cancel_at_period_end then raise exception 'membership_cancel_pending' using errcode = '22023'; end if;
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
  v_start := greatest(v_now, coalesce(v_sub.current_period_end, v_now));
  v_end := v_start + make_interval(months => v_plan.interval_months);
  insert into public.invoices (space_id, user_id, subscription_id, amount_kobo, currency, period_start, period_end, status, due_at, paid_at, plan_id)
    values (p_space, p_user, v_sub.id, v_plan.amount_kobo, v_plan.currency, v_start, v_end, 'paid', v_now, v_now, v_plan.id)
    returning id into v_invoice;
  insert into public.payments (space_id, user_id, invoice_id, reference, amount_kobo, currency, status, channel,
    paid_at, verified_at, recorded_manually, plan_id)
    values (p_space, p_user, v_invoice, v_reference, v_plan.amount_kobo, v_plan.currency, 'success', 'other', v_now, v_now, true, v_plan.id)
    returning * into v_payment;
  update public.subscriptions set status = 'active', current_period_start = v_start, current_period_end = v_end,
    next_charge_at = v_end, failed_attempts = 0, grace_ends_at = null, trial_ends_at = null,
    plan_id = v_plan.id, next_plan_id = case when next_plan_id = v_plan.id then null else next_plan_id end where id = v_sub.id;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'payment.marked_paid', 'payments', v_payment.id,
    jsonb_build_object('member_id', p_user, 'reference', v_reference, 'amount_kobo', v_plan.amount_kobo));
end $$;

-- What "Mark membership paid" would record for her: the plan and price, shown to the owner first.
create function public.admin_membership_due(p_space uuid, p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sub public.subscriptions;
  v_plan public.member_plans;
begin
  if not private.has_role(p_space, '{owner,admin}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into v_sub from public.subscriptions where space_id = p_space and user_id = p_user and status not in ('ended', 'cancelled');
  if v_sub.id is not null then
    -- PLANS-01 (Reviewer): switched off, a move already chosen is ignored and her own plan is charged.
    select * into v_plan from public.member_plans where id = coalesce(case when public.feature_enabled('long_plans', v_sub.space_id) then v_sub.next_plan_id end, v_sub.plan_id);
  else
    select * into v_plan from public.member_plans where space_id = p_space and active order by created_at, id limit 1;
  end if;
  if v_plan.id is null then return null; end if;
  return jsonb_build_object('amount_kobo', v_plan.amount_kobo, 'currency', v_plan.currency, 'months', v_plan.interval_months);
end;
$$;

-- 7. Leaving early --------------------------------------------------------------------------------------------------
create or replace function private.exit_quote(p_space uuid, p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.subscriptions;
  v_fee bigint;
  v_now timestamptz := private.rules_now();
  v_today date := private.member_date(p_space, p_user);
  v_tz text := private.member_time_zone(p_space, p_user);
  v_trial boolean;
  v_until timestamptz;
  v_days integer;
  v_months integer := 1;
begin
  select * into s from public.subscriptions
   where space_id = p_space and user_id = p_user and status not in ('cancelled', 'ended')
   order by created_at desc limit 1;
  if s.id is null then return null; end if;
  select amount_kobo, interval_months into v_fee, v_months from public.member_plans where id = s.plan_id;
  v_months := coalesce(v_months, 1);

  v_trial := s.status = 'trialing' or (s.trial_ends_at is not null and s.trial_ends_at > v_now and s.current_period_end is null);
  v_until := case when v_trial then greatest(coalesce(s.trial_ends_at, v_now), v_now)
                  else greatest(coalesce(s.current_period_end, v_now), v_now) end;
  v_days := case when v_trial then 0 else greatest(0, (v_until at time zone v_tz)::date - v_today) end;
  -- PLANS-01 (Muheez, 18 Dec: option B): no early-exit charge on a 3, 6 or 12-month plan. She keeps access to the end
  -- of what she paid for, and nothing is refunded. Monthly keeps DEC-23's charge unchanged.
  if v_months > 1 and not v_trial then
    v_fee := 0;
  end if;

  return jsonb_build_object(
    'subscription_id', s.id,
    'status', s.status,
    'in_trial', v_trial,
    'access_until', v_until,
    'days_remaining', v_days,
    'fee_kobo', coalesce(v_fee, 0),
    'amount_kobo', v_days * coalesce(v_fee, 0),
    'voice_notes', case when v_months > 1 then 0 else v_days end,
    'plan_months', v_months);
end;
$$;

-- 8. Moving to a longer plan ---------------------------------------------------------------------------------------
-- From her next payment: the renewal (card), the renew link or a transfer an owner records charges the new plan, and
-- she is on it once that is paid. Longer only; p_plan null undoes a move that hasn't started.
create function public.choose_next_plan(p_space uuid, p_plan uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_sub public.subscriptions;
  v_now public.member_plans;
  v_next public.member_plans;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not public.feature_enabled('long_plans', p_space) then raise exception 'plans_off' using errcode = 'P0001'; end if;
  select * into v_sub from public.subscriptions
   where space_id = p_space and user_id = v_user and status not in ('cancelled', 'ended')
   order by created_at desc limit 1 for update;
  -- Before her first payment she simply chooses at checkout; cancelled, there is no next payment.
  if v_sub.id is null or v_sub.current_period_end is null or v_sub.cancel_at_period_end
     or v_sub.status not in ('active', 'past_due') then
    raise exception 'no_next_payment' using errcode = 'P0001';
  end if;
  -- One at a time with the payment: a renewal being charged now keeps the plan it was started with.
  if exists (select 1 from public.payments x
              where x.space_id = p_space and x.user_id = v_user and x.kind = 'membership' and x.status = 'pending'
                and x.created_at > private.rules_now() - case when x.reference like 'wmt\_r%' then interval '1 day' else interval '1 hour' end) then
    raise exception 'payment_in_progress' using errcode = 'P0001';
  end if;
  select * into v_now from public.member_plans where id = v_sub.plan_id;
  if p_plan is not null then
    select * into v_next from public.member_plans
     where id = p_plan and space_id = p_space and (active or offered) and amount_kobo > 0;
    if v_next.id is null then raise exception 'bad_plan' using errcode = '22023'; end if;
    if v_next.interval_months <= coalesce(v_now.interval_months, 1) then raise exception 'not_longer' using errcode = 'P0001'; end if;
  end if;
  update public.subscriptions set next_plan_id = v_next.id where id = v_sub.id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_user, case when v_next.id is null then 'subscription.next_plan_undone' else 'subscription.next_plan' end,
          'subscriptions', v_sub.id,
          jsonb_build_object('from_plan', v_sub.plan_id, 'to_plan', v_next.id, 'months', v_next.interval_months,
                             'amount_kobo', v_next.amount_kobo, 'from', v_sub.next_charge_at));
  return jsonb_build_object('next_plan_id', v_next.id, 'months', v_next.interval_months, 'amount_kobo', v_next.amount_kobo,
                            'from', v_sub.next_charge_at);
end;
$$;

revoke execute on function public.begin_membership_payment(uuid, uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public.admin_mark_membership_paid(uuid, uuid, text, bigint), public.admin_membership_due(uuid, uuid) from public, anon;
grant execute on function public.admin_mark_membership_paid(uuid, uuid, text, bigint), public.admin_membership_due(uuid, uuid) to authenticated;
grant execute on function public.begin_membership_payment(uuid, uuid, text, uuid) to service_role;
revoke execute on function public.membership_plans(uuid), public.save_member_plans(uuid, jsonb),
  public.member_plan_history(uuid), public.choose_next_plan(uuid, uuid) from public, anon;
grant execute on function public.membership_plans(uuid), public.save_member_plans(uuid, jsonb),
  public.member_plan_history(uuid), public.choose_next_plan(uuid, uuid) to authenticated;
