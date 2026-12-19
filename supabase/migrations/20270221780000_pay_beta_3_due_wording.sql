-- PAY-BETA-3 (Reviewer, 19 Dec 04:50): the "due" wording for members with no saved card (moved from the old app, or
-- paying by transfer). When her month ends she gets one notification, "Your membership is due · Pay N5,000 from
-- Membership within 5 days to keep ticking", instead of "Time to renew" and "Your membership payment didn't go through"
-- in the same minute. A refused card keeps "didn't go through". claim_renewals is PLANS-01's with that one notice
-- changed; renewal_missed is PAY-04's with its notice skipped for a member with no card.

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
      -- PAY-BETA-3 (Reviewer, 19 Dec): one plain notice, with the price and the grace; renewal_missed sends nothing more
      -- for a member with no card (never "didn't go through" when nothing was charged).
      perform private.queue_notification(r.space_id, r.user_id, 'system', 'Your membership is due',
        'Pay ' || private.money_text(r.amount_kobo, r.currency) || ' from Membership within 5 days to keep ticking.',
        '/you/membership', 'renew-link:' || r.id || ':' || (r.current_period_end at time zone 'Africa/Lagos')::date, true);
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

create or replace function private.renewal_missed(p_sub uuid, p_reason text)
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
$$;
