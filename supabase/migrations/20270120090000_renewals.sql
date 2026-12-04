-- PAY-04: the renewal engine (07 C19; DEC-20, DEC-21; 01 Engineering Design 8.3).
--
-- A membership renews on the member's own date (next_charge_at, set when they paid, PAY-02):
--   * the day before: a reminder ("Your membership renews tomorrow");
--   * on the day: the payments Worker charges the saved card (Paystack charge_authorization) for a
--     pending payment that claim_renewals opens; success is applied by the verified webhook
--     (PAY-03), which extends the period from the end of the current one;
--   * a failed charge: past_due with 5 days' grace from the due date, retried on day 1 and day 3;
--   * transfer and USSD payers (no reusable card) get a "Renew your membership" link instead of a
--     charge, with the same grace;
--   * after the grace (day 5) the fee is overdue: ticking is blocked and a day blocked at its lock
--     counts as missed (DEC-21). This goes through private.overdue_items, which ticking and the day
--     engine already use, so nothing else changes. Paying ends it at once.
--   * paused and cancelled memberships are never charged.

-- Overdue now includes an unpaid membership past its grace (DEC-21). The fee appears as one more
-- row: callers only ask whether anything is overdue, never which kind.
create or replace function private.overdue_items(p_space uuid, p_user uuid, p_at timestamptz)
returns setof public.miss_items
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.miss_items i
   where i.space_id = p_space and i.owner_id = p_user and i.status <> 'void'
     and i.due_at <= p_at
     and coalesce(least(i.submitted_at, i.bailed_at, i.confirmed_at), 'infinity') > p_at
  union all
  select (jsonb_populate_record(null::public.miss_items, jsonb_build_object(
           'id', s.id, 'space_id', s.space_id, 'owner_id', s.user_id, 'member_id', s.user_id,
           'day', (s.grace_ends_at at time zone 'UTC')::date, 'kind', 'donation', 'due_at', s.grace_ends_at,
           'status', 'open', 'note', 'membership fee'))).*
    from public.subscriptions s
   where s.space_id = p_space and s.user_id = p_user
     and s.status in ('past_due', 'blocked') and s.grace_ends_at is not null and s.grace_ends_at <= p_at
$$;

-- The day before: a reminder, once per renewal date.
create function private.renewal_reminders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  n integer := 0;
begin
  for r in select s.*, p.amount_kobo
             from public.subscriptions s join public.member_plans p on p.id = s.plan_id
            where s.status = 'active' and not s.cancel_at_period_end and s.next_charge_at is not null
              and s.next_charge_at > private.rules_now() + interval '12 hours'
              and s.next_charge_at <= private.rules_now() + interval '36 hours' loop
    perform private.queue_notification(r.space_id, r.user_id, 'system', 'Your membership renews tomorrow',
      format('₦%s from your saved card, or pay by transfer from Membership.', to_char(r.amount_kobo / 100, 'FM999,999,990')),
      '/you/membership', 'renewal-reminder:' || r.id || ':' || (r.next_charge_at at time zone 'Africa/Lagos')::date);
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- What happens when a renewal can't be charged: past_due, grace to 5 days after the due date, and
-- the next try on day 1, then day 3, then none (the member pays from Membership).
create function private.renewal_missed(p_sub uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions;
  v_due timestamptz;
begin
  select * into s from public.subscriptions where id = p_sub for update;
  if s.id is null then return; end if;
  -- The due date is the first missed one (kept while retrying).
  v_due := coalesce(s.grace_ends_at - interval '5 days', s.next_charge_at, private.rules_now());
  update public.subscriptions
     set status = 'past_due',
         failed_attempts = least(s.failed_attempts + 1, 10),
         grace_ends_at = v_due + interval '5 days',
         next_charge_at = case s.failed_attempts when 0 then v_due + interval '1 day'
                                                 when 1 then v_due + interval '3 days' end
   where id = s.id;
  if s.failed_attempts = 0 then
    perform private.queue_notification(s.space_id, s.user_id, 'system', 'Your membership payment didn''t go through',
      'Renew from Membership within 5 days to keep ticking.', '/you/membership', 'renewal-failed:' || s.id || ':' || v_due::date, true);
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (s.space_id, null, 'subscription.renewal_missed', 'subscriptions', s.id,
          jsonb_build_object('attempt', s.failed_attempts + 1, 'reason', left(p_reason, 200)));
end;
$$;

-- For the Worker: renewals due now on a reusable card, each with a pending payment and our
-- reference. Members without one get the renew link instead (and the same grace). Claimed rows
-- can't be claimed again while their payment is pending.
create function public.claim_renewals(p_limit integer default 20)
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
       and not exists (select 1 from public.payments x
                        where x.space_id = s.space_id and x.user_id = s.user_id and x.kind = 'membership'
                          and x.status = 'pending' and x.created_at > private.rules_now() - interval '1 day')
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

-- For the Worker: Paystack refused the charge. The payment fails; the membership goes past_due.
create function public.renewal_failed(p_reference text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.payments;
  v_sub uuid;
begin
  update public.payments set status = 'failed', gateway_response = left(p_reason, 200)
   where reference = p_reference and status = 'pending'
  returning * into p;
  if p.id is null then return; end if;
  update public.invoices set status = 'void' where id = p.invoice_id and status = 'open'
  returning subscription_id into v_sub;
  if v_sub is not null then perform private.renewal_missed(v_sub, p_reason); end if;
end;
$$;

-- Once a day: the grace is over for memberships still unpaid (status follows what overdue_items
-- already enforces from the moment the grace ends).
create function private.block_lapsed_memberships()
returns integer
language sql
security definer
set search_path = ''
as $$
  with b as (
    update public.subscriptions set status = 'blocked'
     where status = 'past_due' and grace_ends_at is not null and grace_ends_at <= private.rules_now()
    returning id, space_id
  )
  select count(*)::integer from b
$$;

revoke execute on function private.renewal_reminders(), private.renewal_missed(uuid, text), private.block_lapsed_memberships()
  from public, anon, authenticated;
revoke execute on function public.claim_renewals(integer), public.renewal_failed(text, text) from public, anon, authenticated;
grant execute on function public.claim_renewals(integer), public.renewal_failed(text, text) to service_role;

select cron.schedule('wmt-renewal-reminders', '40 * * * *', 'select private.renewal_reminders()');
select cron.schedule('wmt-block-lapsed-memberships', '10 * * * *', 'select private.block_lapsed_memberships()');
