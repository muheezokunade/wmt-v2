-- Dec-46 (Muheez, 5 Dec): owners and admins of a Space never get a free trial or a membership fee.
-- PAY-07 already starts trials for members only. Here:
--   1. the checkout refuses an owner or admin ('exempt'), so they are never asked to pay;
--   2. making someone an owner or admin ends any membership subscription they had as a member, so
--      it is never renewed, never charged and never blocks their ticking (PAY-04 skips ended ones);
--   3. owners and admins who have one today get the same.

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

create function private.end_fee_for_staff()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  s record;
begin
  if new.role not in ('owner', 'admin') or new.status <> 'active' then return new; end if;
  for s in
    update public.subscriptions set status = 'ended', cancel_at_period_end = true, next_charge_at = null,
           cancelled_at = coalesce(cancelled_at, private.rules_now())
     where space_id = new.space_id and user_id = new.user_id and status not in ('cancelled', 'ended')
    returning id
  loop
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (new.space_id, null, 'subscription.ended_exempt', 'subscriptions', s.id, jsonb_build_object('role', new.role));
  end loop;
  return new;
end;
$$;
create trigger memberships_fee_exempt after insert or update of role, status on public.memberships
  for each row execute function private.end_fee_for_staff();

-- Owners and admins today.
with ended as (
  update public.subscriptions s set status = 'ended', cancel_at_period_end = true, next_charge_at = null,
         cancelled_at = coalesce(s.cancelled_at, now())
    from public.memberships m
   where m.space_id = s.space_id and m.user_id = s.user_id and m.role in ('owner', 'admin') and m.status = 'active'
     and s.status not in ('cancelled', 'ended')
  returning s.id, s.space_id, m.role
)
insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
select space_id, null, 'subscription.ended_exempt', 'subscriptions', id, jsonb_build_object('role', role) from ended;

revoke execute on function private.end_fee_for_staff() from public, anon, authenticated;
