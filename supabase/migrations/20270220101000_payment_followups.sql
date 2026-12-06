-- Payments follow-ups from the 6 Dec audit of PAY-02 and PAY-07 (function before polish).
-- 1. PAY-07: a member is charged their own plan's price, not the Space's current plan.
-- 2. PAY-02/PAY-04: a Popup the member opened and closed leaves a pending payment; it held up their card
--    renewal for a day. Now only an hour (a renewal charge we started still waits a day).

create or replace function public.begin_membership_payment(p_space uuid, p_user uuid, p_email text)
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
  if v_sub.plan_id is not null then select * into v_plan from public.member_plans where id = v_sub.plan_id; end if;
  if v_plan.id is null then
    select * into v_plan from public.member_plans where space_id = p_space and active order by created_at limit 1;
  end if;
  if v_plan.id is null or v_plan.amount_kobo <= 0 then raise exception 'no_plan' using errcode = 'P0001'; end if;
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
    select s.id, s.space_id, s.user_id, s.payment_method_id, s.current_period_end, p.amount_kobo, p.currency,
           m.authorization_code, m.reusable, m.disabled_at, c.email
      from public.subscriptions s
      join public.member_plans p on p.id = s.plan_id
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
    insert into public.invoices (space_id, user_id, subscription_id, kind, amount_kobo, currency, status, due_at)
    values (r.space_id, r.user_id, r.id, 'membership', r.amount_kobo, r.currency, 'open', private.rules_now())
    returning id into v_invoice;
    -- created_at on the rules clock, so "pending within a day" means the same thing in tests.
    insert into public.payments (space_id, user_id, invoice_id, reference, amount_kobo, currency, kind, status, payment_method_id, created_at)
    values (r.space_id, r.user_id, v_invoice, v_ref, r.amount_kobo, r.currency, 'membership', 'pending', r.payment_method_id, private.rules_now());
    subscription_id := r.id; reference := v_ref; amount_kobo := r.amount_kobo; currency := r.currency;
    email := r.email; authorization_code := r.authorization_code;
    return next;
  end loop;
end;
$$;
