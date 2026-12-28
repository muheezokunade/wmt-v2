-- public.claim_renewals(p_limit integer)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270120090000_renewals.sql
--   20270220101000_payment_followups.sql
--   20270221570000_plans01_long_plans.sql
--   20270221780000_pay_beta_3_due_wording.sql
--   20270222115000_renewal_once.sql
--   20270222150000_closed_group_renewals.sql
--   20270222166000_deactivate_member.sql
--   20270222640000_refund_told.sql
--   20270222730000_notices_wait.sql
--   20270222930000_no_fee.sql
--   20270222940000_fee_deadline.sql
--   20270222950000_fee_words.sql

CREATE OR REPLACE FUNCTION public.claim_renewals(p_limit integer DEFAULT 20)
 RETURNS TABLE(subscription_id uuid, reference text, amount_kobo bigint, currency text, email text, authorization_code text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r record;
  v_invoice uuid;
  v_ref text;
begin
  for r in
    select s.id, s.space_id, s.user_id, s.payment_method_id, s.current_period_end, s.refunded_kobo, p.id as plan_id, p.amount_kobo, p.currency,
           m.authorization_code, m.reusable, m.disabled_at, c.email
      from public.subscriptions s
      -- PLANS-01: a move to a longer plan starts with this charge.
      -- Switched off, a move already chosen is ignored (Reviewer, 18 Dec): she renews on her own plan.
      join public.member_plans p on p.id = coalesce(case when public.feature_enabled('long_plans', s.space_id) then s.next_plan_id end, s.plan_id)
      left join public.payment_methods m on m.id = s.payment_method_id
      left join public.billing_customers c on c.space_id = s.space_id and c.user_id = s.user_id
     where s.status in ('active', 'past_due') and not s.cancel_at_period_end
       -- DEACTIVATE: never while they are away.
       and not exists (select 1 from public.memberships ms where ms.space_id = s.space_id and ms.user_id = s.user_id and ms.status = 'deactivated')
       -- CLOSED-GROUP: only an open group's members are renewed.
       and exists (select 1 from public.spaces sp where sp.id = s.space_id and sp.status = 'active')
       -- NO-FEE (930000): never for someone who pays no fee.
       and not private.pays_no_fee(s.space_id, s.user_id)
       -- PAYMENTS-CHECK: only someone who is in the group.
       and exists (select 1 from public.memberships am where am.space_id = s.space_id and am.user_id = s.user_id and am.status = 'active')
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
    -- PAYMENTS-CHECK: a checkout opening right now holds this lock (A-05); one that has just opened shows up here.
    continue when not pg_try_advisory_xact_lock(hashtextextended('a05_checkout:' || r.space_id::text || ':' || r.user_id::text, 0));
    continue when exists (select 1 from public.payments x
                           where x.space_id = r.space_id and x.user_id = r.user_id and x.kind = 'membership' and x.status = 'pending'
                             and x.created_at > private.rules_now() - case when x.reference like 'wmt\_r%' then interval '1 day' else interval '1 hour' end);
    if r.authorization_code is null or not coalesce(r.reusable, false) or r.disabled_at is not null or r.email is null then
      -- Transfer or USSD payer: the renew link, and the same grace.
      -- PAY-BETA-3 (Reviewer, 19 Dec): one plain notice, with the price and the grace; renewal_missed sends nothing more
      -- for a member with no card (never "didn't go through" when nothing was charged).
      -- REFUND-TOLD: not to someone who has just had their money back; Membership says what to do if they want to stay.
      if r.refunded_kobo is null then
        perform private.queue_notification_by_day(r.space_id, r.user_id, 'system', 'Your membership is due today',
          private.money_text(r.amount_kobo, r.currency) || ' keeps the platform and community running. Pay from Membership by '
            || private.deadline_words(r.space_id, r.user_id, private.fee_deadline(r.space_id, r.user_id,
                 (select case when x.status = 'past_due' then coalesce(x.unpaid_since, x.next_charge_at, private.rules_now())
                              else coalesce(x.next_charge_at, private.rules_now()) end from public.subscriptions x where x.id = r.id)))
            || case when private.paused_by_more_than_fee(r.space_id, r.user_id) then '.' else ' to keep ticking.' end,
          '/you/membership', 'renew-link:' || r.id || ':' || (r.current_period_end at time zone 'Africa/Lagos')::date, true);
      end if;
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
$function$;
