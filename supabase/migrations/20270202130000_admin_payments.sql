-- A-03: payment records and audited changes made by a Space's administrators.
alter table public.payments add column recorded_manually boolean not null default false;
alter table public.refunds add column request_reference text unique;
alter table public.refunds add column provider_status text check (provider_status in ('pending', 'processing', 'needs-attention', 'processed', 'failed'));

create function public.admin_payment_overview(p_space uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_members jsonb; v_payments jsonb; v_exits jsonb := '[]';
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
    'dispute', d.details->>'status', 'possible_duplicate', exists (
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

  -- PAY-06 supplies this table. The rest of the console can be previewed before PAY-06 is deployed.
  if to_regclass('public.membership_exits') is not null then
    execute $exits$
      select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'user', e.user_id, 'amount', e.amount_kobo,
        'days', e.days_remaining, 'voice_notes', e.voice_notes, 'settled_at', e.settled_at,
        'settlement', a.details->>'settlement') order by e.cancelled_at desc), '[]')
      from public.membership_exits e left join lateral (
        select l.details from public.audit_log l where l.space_id = e.space_id and l.target_id = e.id
         and l.action = 'membership.exit_fee_settled' order by l.created_at desc limit 1
      ) a on true where e.space_id = $1
    $exits$ into v_exits using p_space;
  end if;

  return jsonb_build_object('members', v_members, 'payments', v_payments, 'exits', v_exits);
end $$;

create function public.admin_mark_membership_paid(p_space uuid, p_user uuid, p_reference text)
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
    select * into v_plan from public.member_plans where id = v_sub.plan_id;
  else
    select * into v_plan from public.member_plans where space_id = p_space and active order by created_at, id limit 1;
  end if;
  if v_plan.id is null or v_plan.amount_kobo <= 0 then raise exception 'membership_plan_unavailable' using errcode = '22023'; end if;
  if v_sub.id is null then
    insert into public.subscriptions (space_id, user_id, plan_id, status)
    values (p_space, p_user, v_plan.id, 'active') returning * into v_sub;
  end if;
  v_start := greatest(v_now, coalesce(v_sub.current_period_end, v_now));
  v_end := v_start + make_interval(months => v_plan.interval_months);
  insert into public.invoices (space_id, user_id, subscription_id, amount_kobo, currency, period_start, period_end, status, due_at, paid_at)
    values (p_space, p_user, v_sub.id, v_plan.amount_kobo, v_plan.currency, v_start, v_end, 'paid', v_now, v_now)
    returning id into v_invoice;
  insert into public.payments (space_id, user_id, invoice_id, reference, amount_kobo, currency, status, channel,
    paid_at, verified_at, recorded_manually)
    values (p_space, p_user, v_invoice, v_reference, v_plan.amount_kobo, v_plan.currency, 'success', 'other', v_now, v_now, true)
    returning * into v_payment;
  update public.subscriptions set status = 'active', current_period_start = v_start, current_period_end = v_end,
    next_charge_at = v_end, failed_attempts = 0, grace_ends_at = null, trial_ends_at = null where id = v_sub.id;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'payment.marked_paid', 'payments', v_payment.id,
    jsonb_build_object('member_id', p_user, 'reference', v_reference, 'amount_kobo', v_plan.amount_kobo));
end $$;

create function public.admin_settle_membership_exit(p_space uuid, p_exit uuid, p_settlement text, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := private.current_user_id(); v_amount bigint; v_note text := btrim(p_note);
begin
  perform private.require_admin(p_space);
  if p_settlement is null or p_settlement not in ('collected', 'waived') or v_note is null or length(v_note) not between 3 and 300 then
    raise exception 'exit_settlement_details_required' using errcode = '22023';
  end if;
  if p_settlement = 'waived' and not private.has_role(p_space, '{owner}') then
    raise exception 'owner_required' using errcode = '42501';
  end if;
  if to_regclass('public.membership_exits') is null then raise exception 'exit_unavailable' using errcode = '22023'; end if;
  execute $settle$
    update public.membership_exits set settled_at = private.rules_now(), settled_by = $1, settlement_note = $2
    where id = $3 and space_id = $4 and amount_kobo > 0 and settled_at is null returning amount_kobo
  $settle$ into v_amount using u, v_note, p_exit, p_space;
  if v_amount is null then raise exception 'exit_unavailable' using errcode = '22023'; end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, u, 'membership.exit_fee_settled', 'membership_exits', p_exit,
    jsonb_build_object('settlement', p_settlement, 'amount_kobo', v_amount, 'note', v_note));
end $$;

-- Only the Worker can reserve a refund, after Supabase Auth has identified the caller.
create function public.reserve_admin_refund(p_space uuid, p_payment uuid, p_actor uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.payments; r public.refunds; v_id uuid := gen_random_uuid();
begin
  if not exists (select from public.memberships where space_id = p_space and user_id = p_actor
    and status = 'active' and role in ('owner', 'admin')) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) not between 3 and 300 then raise exception 'refund_reason_required' using errcode = '22023'; end if;
  select * into p from public.payments where space_id = p_space and id = p_payment for update;
  if not found or p.status <> 'success' or p.recorded_manually or p.paystack_id is null or p.kind <> 'membership'
    or exists (select from public.refunds f where f.payment_id = p.id and f.status = 'processed')
  then raise exception 'payment_not_refundable' using errcode = '22023'; end if;
  select * into r from public.refunds where payment_id = p.id and status = 'pending' order by created_at desc limit 1;
  if r.id is null then
    insert into public.refunds (id, space_id, payment_id, amount_kobo, reason, requested_by, request_reference)
    values (v_id, p_space, p_payment, p.amount_kobo, 'refund', p_actor, 'wmt_refund_' || replace(v_id::text, '-', ''))
    returning * into r;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (p_space, p_actor, 'payment.refund_requested', 'payments', p.id,
      jsonb_build_object('reference', r.request_reference, 'amount_kobo', r.amount_kobo, 'reason', btrim(p_reason)));
  end if;
  return jsonb_build_object('request', r.request_reference, 'payment_reference', p.reference,
    'payment_id', p.paystack_id, 'currency', p.currency, 'amount', r.amount_kobo,
    'provider_status', r.provider_status);
end $$;

create function public.record_admin_refund_update(p_request text, p_provider_id bigint, p_state text)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.refunds;
begin
  if p_provider_id is null or p_provider_id <= 0 or p_state is null
    or p_state not in ('pending', 'processing', 'needs-attention', 'failed')
  then raise exception 'invalid_refund_state' using errcode = '22023'; end if;
  select rr.* into r from public.refunds rr join public.payments p on p.id = rr.payment_id
    where rr.request_reference is not null
      and (rr.request_reference = p_request or (p_request is null and rr.paystack_refund_id = p_provider_id))
    for update of p;
  if r.id is null or r.status <> 'pending' or (r.paystack_refund_id is not null and r.paystack_refund_id <> p_provider_id)
    or exists (select from public.refunds x where x.paystack_refund_id = p_provider_id and x.id <> r.id)
  then return; end if;
  update public.refunds set paystack_refund_id = p_provider_id, provider_status = case when p_state = 'pending' and r.provider_status in ('processing', 'needs-attention')
                           then r.provider_status else p_state end,
    status = case when p_state = 'failed' then 'failed' else 'pending' end
  where id = r.id and status = 'pending';
  if p_state = 'failed' then
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (r.space_id, null, 'payment.refund_failed', 'payments', r.payment_id,
      jsonb_build_object('reference', r.request_reference, 'amount_kobo', r.amount_kobo));
  end if;
end $$;

-- The verified PAY-08 webhook still owns reversals and entitlement changes. Fold a completed
-- provider refund into its pending row so the payment history has one record for the refund.
create function private.attach_admin_refund_to_reversal()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if new.status <> 'processed' or new.reason is distinct from 'refund' or new.paystack_refund_id is null then return new; end if;
  select r.id into v_id from public.refunds r where r.payment_id = new.payment_id
    and r.request_reference is not null and r.status = 'pending'
    and (r.paystack_refund_id = new.paystack_refund_id or (r.paystack_refund_id is null and r.amount_kobo = new.amount_kobo))
    order by (r.paystack_refund_id is not null) desc, r.created_at limit 1;
  if v_id is null then return new; end if;
  update public.refunds set status = 'processed', provider_status = 'processed', processed_at = new.processed_at,
    paystack_refund_id = new.paystack_refund_id, amount_kobo = new.amount_kobo where id = v_id;
  return null;
end $$;
create trigger attach_admin_refund_to_reversal before insert on public.refunds for each row
  execute function private.attach_admin_refund_to_reversal();

revoke execute on function public.admin_payment_overview(uuid), public.admin_mark_membership_paid(uuid, uuid, text),
  public.admin_settle_membership_exit(uuid, uuid, text, text) from public, anon;
grant execute on function public.admin_payment_overview(uuid), public.admin_mark_membership_paid(uuid, uuid, text),
  public.admin_settle_membership_exit(uuid, uuid, text, text) to authenticated;
revoke execute on function public.reserve_admin_refund(uuid, uuid, uuid, text),
  public.record_admin_refund_update(text, bigint, text), private.attach_admin_refund_to_reversal() from public, anon, authenticated;
grant execute on function public.reserve_admin_refund(uuid, uuid, uuid, text),
  public.record_admin_refund_update(text, bigint, text) to service_role;

-- External receipts do not need a matching Paystack transaction.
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
                                              missing_in_wmt, missing_in_paystack, amount_mismatch, ok)
  with k as (
    select x ->> 'reference' as reference, (x ->> 'amount')::bigint as amount_kobo,
           upper(coalesce(x ->> 'currency', 'NGN')) as currency, nullif(x ->> 'paid_at', '')::timestamptz as paid_at
      from jsonb_array_elements(coalesce(p_paystack, '[]')) x
     where x ->> 'status' = 'success' and coalesce(x ->> 'reference', '') <> ''
  ), w as (
    select p.reference, p.amount_kobo, p.currency, p.paid_at, p.space_id, p.user_id
      from public.payments p
     where p.status = 'success' and not p.recorded_manually and p.paid_at >= p_from and p.paid_at < p_to
  )
  select p_from, p_to,
         (select count(*) from k), (select count(*) from w),
         -- Paystack says paid; we don't have it as paid (looked up over all time, not just the window).
         coalesce((select jsonb_agg(jsonb_build_object('reference', k.reference, 'amount_kobo', k.amount_kobo, 'paid_at', k.paid_at,
                                                       'our_status', p.status) order by k.paid_at, k.reference)
                     from k left join public.payments p on p.reference = k.reference
                    where p.id is null or p.status <> 'success'), '[]'),
         -- We say paid in the window; Paystack's list for the window doesn't have it.
         coalesce((select jsonb_agg(jsonb_build_object('reference', w.reference, 'amount_kobo', w.amount_kobo, 'paid_at', w.paid_at,
                                                       'space_id', w.space_id, 'user_id', w.user_id) order by w.paid_at, w.reference)
                     from w where not exists (select 1 from k where k.reference = w.reference)), '[]'),
         coalesce((select jsonb_agg(jsonb_build_object('reference', k.reference, 'paystack_kobo', k.amount_kobo, 'wmt_kobo', p.amount_kobo,
                                                       'paystack_currency', k.currency, 'wmt_currency', p.currency) order by k.reference)
                     from k join public.payments p on p.reference = k.reference and p.status = 'success'
                    where p.amount_kobo <> k.amount_kobo or p.currency <> k.currency), '[]'),
         false
  returning * into v_row;

  update public.payment_reconciliations
     set ok = (missing_in_wmt = '[]'::jsonb and missing_in_paystack = '[]'::jsonb and amount_mismatch = '[]'::jsonb)
   where id = v_row.id
  returning * into v_row;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  select null, null, 'payments.reconciled', 'payment_reconciliations', v_row.id,
         jsonb_build_object('ok', v_row.ok, 'missing_in_wmt', jsonb_array_length(v_row.missing_in_wmt),
                            'missing_in_paystack', jsonb_array_length(v_row.missing_in_paystack),
                            'amount_mismatch', jsonb_array_length(v_row.amount_mismatch));
  return v_row;
end;
$$;

revoke execute on function public.reconcile_payments(timestamptz, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.reconcile_payments(timestamptz, timestamptz, jsonb) to service_role;
