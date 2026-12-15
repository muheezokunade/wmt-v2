-- A-05 (#334): two checkouts both paid charged a member twice.
--
-- begin_membership_payment opened a new pending payment (and Paystack transaction) on every call, so
-- a double tap, a second tab or a closed-and-reopened Popup gave the member two live checkouts, and
-- each verified payment stacks a period: in the audit two paid checkouts gave 2 payments and 62 days.
-- It also didn't look at a card renewal (wmt_r…) that was already being charged.
--
-- Now, per member and Space, under an advisory lock so two starts at once queue:
--   * a pending card renewal from the last day refuses a new checkout (renewal_pending);
--   * an open checkout from the last 30 minutes is reused: the Worker gets its reference and the
--     Paystack access code it saved, and opens the same transaction again (no second one);
--   * one started under 2 minutes ago that Paystack hasn't answered yet refuses (checkout_open);
--   * an older one Paystack never answered, or one for an old price, is abandoned first.
-- The access code lives in private.checkout_access, written only by the Worker (service role).
-- The body is otherwise 20270220101000_payment_followups.sql's; a later change copies this version.

create table private.checkout_access (
  payment_id   uuid primary key references public.payments (id) on delete cascade,
  access_code  text not null check (length(access_code) between 1 and 200),
  saved_at     timestamptz not null default now()
);
revoke all on private.checkout_access from public, anon, authenticated;

create function public.save_checkout_access(p_reference text, p_access_code text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.checkout_access (payment_id, access_code)
  select p.id, p_access_code from public.payments p
   where p.reference = p_reference and p.status = 'pending'
  on conflict (payment_id) do update set access_code = excluded.access_code, saved_at = now();
$$;
revoke execute on function public.save_checkout_access(text, text) from public, anon, authenticated;
grant execute on function public.save_checkout_access(text, text) to service_role;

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
  v_open record;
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
  select p.id, p.reference, p.amount_kobo, p.currency, p.created_at, a.access_code into v_open
    from public.payments p
    left join private.checkout_access a on a.payment_id = p.id
   where p.space_id = p_space and p.user_id = p_user and p.kind = 'membership' and p.status = 'pending'
     and p.reference ~ '^wmt_[0-9a-f]{32}$' and p.created_at > now() - interval '30 minutes'
   order by p.created_at desc limit 1;
  if v_open.id is not null then
    if v_open.access_code is not null and v_open.amount_kobo = v_plan.amount_kobo then
      return jsonb_build_object('payment_id', v_open.id, 'reference', v_open.reference, 'amount_kobo', v_open.amount_kobo,
                                'currency', v_open.currency, 'access_code', v_open.access_code, 'reused', true);
    end if;
    -- Started under two minutes ago and Paystack hasn't answered it yet: that checkout is still opening.
    if v_open.access_code is null and v_open.created_at > now() - interval '2 minutes' then
      raise exception 'checkout_open' using errcode = 'P0001';
    end if;
    -- Older with no Paystack transaction, or for an old price: it can't be paid, so close it.
    perform public.abandon_payment(v_open.reference, 'a05: replaced by a new checkout');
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
