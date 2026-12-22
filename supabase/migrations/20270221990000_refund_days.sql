-- REFUND-DAYS (second independent audit, High): a full refund or chargeback takes back exactly the period that payment
-- bought. apply_payment_reversal took calendar months off current_period_end, and month ends don't undo: 31 Jan + 1 month
-- = 28 Feb, but 28 Feb - 1 month = 28 Jan. A member who paid February ahead and had it refunded lost up to 3 days of
-- January she had paid for, and was due 3 days early.
--
-- private.period_without works out what she keeps from her retained paid invoices, which record the period each payment
-- bought (F18-09):
--   * basis 'invoices': the refunded period's own start is where she was paid to before it. Later payments she keeps
--     follow on from there, one after another, each for its own months, and their invoices are updated to say so. Days a
--     pause added (between two payments, or since the last) stay hers.
--   * basis 'untouched': the refunded month ended before a gap in her payments, another kept payment paid for the same
--     month, or it was for an earlier membership she cancelled. The current period stands. Before this, a chargeback of an old month could put a paid-up member past due.
--   * basis 'period_start' and 'calendar', the explicit fallback for a payment with no recorded period (none since
--     F18-09): the current period's own start when it is exactly that payment's months before the end; otherwise the
--     latest day whose months still lead to her end date, so it never takes more days than the payment gave.
-- Each full reversal of a membership month is audited as subscription.period_taken_back with its basis, from and to.
-- apply_payment_reversal is otherwise PAY-BETA-1's.

create function private.period_without(p_sub uuid, p_payment uuid, p_months integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions;
  p public.payments;
  v public.invoices;      -- the refunded payment's invoice
  n record;               -- each later period she keeps
  v_cursor timestamptz;   -- paid through, without the refunded payment
  v_was timestamptz;      -- paid through as it was, at the same point
  v_start timestamptz;
  v_new timestamptz;
begin
  select * into s from public.subscriptions where id = p_sub;
  select * into p from public.payments where id = p_payment;
  select * into v from public.invoices where id = p.invoice_id;

  if v.period_start is null or v.period_end is null then
    -- The fallback: this payment's period was never recorded.
    if s.current_period_start + make_interval(months => p_months) = s.current_period_end then
      return jsonb_build_object('basis', 'period_start', 'start', null, 'end', s.current_period_start);
    end if;
    v_cursor := s.current_period_end - make_interval(months => p_months);
    while v_cursor + interval '1 day' + make_interval(months => p_months) = s.current_period_end loop
      v_cursor := v_cursor + interval '1 day';
    end loop;
    return jsonb_build_object('basis', 'calendar', 'start', null, 'end', v_cursor);
  end if;

  -- Nothing to take back from this membership when the payment was for an earlier one she cancelled, when another
  -- payment she keeps already pays for this very period, or when a gap she didn't pay for comes after it: a payment
  -- after a gap started a new run on the day it was paid (or, in the old app's records, in a later month). A period
  -- that starts later than the last one ended for any other reason was moved by a pause, and still follows on.
  if v.subscription_id <> p_sub
     or exists (select 1 from private.kept_periods(p_sub, p_payment) k where k.period_start = v.period_start)
     or exists (select 1 from (select k.period_start, k.imported, k.started_when_paid,
                                      lag(k.period_end, 1, v.period_end) over (order by k.period_start) as last_end
                                 from private.kept_periods(p_sub, p_payment) k where k.period_start > v.period_start) g
                 where g.period_start > g.last_end and (g.imported or g.started_when_paid)) then
    return jsonb_build_object('basis', 'untouched');
  end if;

  v_cursor := v.period_start;
  v_was := v.period_end;
  for n in select * from private.kept_periods(p_sub, p_payment) k where k.period_start > v.period_start order by k.period_start loop
    continue when n.imported and n.period_start < v_was;   -- the old app's second payment for the same month
    v_start := v_cursor + (n.period_start - v_was);
    v_new := v_start + make_interval(months => n.months);
    update public.invoices set period_start = v_start, period_end = v_new where id = n.invoice_id;
    v_cursor := v_new;
    v_was := n.period_end;
  end loop;
  -- Days added to the end since her last payment (a pause) stay hers.
  v_cursor := v_cursor + (s.current_period_end - v_was);
  if v_start is null then
    select k.period_start into v_start from private.kept_periods(p_sub, p_payment) k
     where k.period_start < v.period_start order by k.period_start desc limit 1;
  end if;
  return jsonb_build_object('basis', 'invoices', 'start', v_start, 'end', v_cursor);
end;
$$;

-- The periods her paid membership payments bought, apart from one: this subscription's, and the old app's records
-- (imported without a subscription). Not payments that gave no month (F18-11, F18-12) or were reversed.
create function private.kept_periods(p_sub uuid, p_except uuid)
returns table (invoice_id uuid, period_start timestamptz, period_end timestamptz, months integer, imported boolean, started_when_paid boolean)
language sql
stable security definer
set search_path = ''
as $$
  select i.id, i.period_start, i.period_end, coalesce(m.interval_months, 1), i.subscription_id is null,
         exists (select 1 from public.payments q where q.user_id = s.user_id and q.space_id = s.space_id and q.paid_at = i.period_start)
    from public.subscriptions s
    join public.invoices i on i.space_id = s.space_id and i.user_id = s.user_id and i.kind = 'membership' and i.status = 'paid'
                          and (i.subscription_id = s.id or i.subscription_id is null) and i.period_start is not null and i.period_end is not null
    join public.payments p on p.invoice_id = i.id and p.status = 'success' and p.id <> p_except and not private.gave_no_month(p.id)
    left join public.member_plans m on m.id = p.plan_id
   where s.id = p_sub
$$;

revoke all on function private.period_without(uuid, uuid, integer), private.kept_periods(uuid, uuid) from public, anon, authenticated;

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
  v_kept jsonb;
  v_end timestamptz;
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
        -- REFUND-DAYS: what she keeps comes from her retained paid invoices, not from calendar months taken off the end.
        v_kept := private.period_without(v_sub.id, p.id, v_months);
        -- 'untouched': the payment refunded isn't part of the period she is paid to now (see above). The period stands.
        if v_kept ->> 'basis' <> 'untouched' then
          v_end := (v_kept ->> 'end')::timestamptz;
          v_paid_through := greatest(private.rules_now(), v_end);
          update public.subscriptions
             set current_period_start = case
                   when (v_kept ->> 'start')::timestamptz < v_paid_through then (v_kept ->> 'start')::timestamptz
                   when current_period_start < v_paid_through then current_period_start
                   else v_paid_through - make_interval(months => v_months) end,
                 current_period_end = v_paid_through,
                 next_charge_at = v_paid_through
           where id = v_sub.id;
          -- Nothing left paid: past due with the usual grace, so they can pay again.
          if v_end <= private.rules_now() then
            update public.subscriptions
               set status = 'past_due', grace_ends_at = private.rules_now() + interval '5 days', failed_attempts = 0
             where id = v_sub.id and status in ('active', 'past_due');
          end if;
        end if;
        insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
        values (p.space_id, null, 'subscription.period_taken_back', 'subscriptions', v_sub.id,
                jsonb_build_object('reference', p.reference, 'months', v_months, 'kind', p_kind, 'basis', v_kept ->> 'basis',
                                   'from', v_sub.current_period_end, 'to', coalesce(v_paid_through, v_sub.current_period_end)));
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
        -- PAY-BETA-1 (Reviewer, 19 Dec): any plan length. A payment refunded or charged back in full takes her card off
        -- renewals, so nothing is taken again by itself: before this a monthly one went past due with next_charge_at
        -- now, and claim_renewals charged the same card N5,000 again within a minute. The card itself is kept; she
        -- pays again herself from Membership if she wants to.
        update public.subscriptions set payment_method_id = null
         where id = v_sub.id and payment_method_id is not null;
        if found then
          insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
          values (p.space_id, null, 'subscription.card_removed', 'subscriptions', v_sub.id,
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

revoke execute on function public.apply_payment_reversal(text, text, bigint, bigint) from public, anon, authenticated;
