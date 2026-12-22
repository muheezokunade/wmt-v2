-- private.period_without(p_sub uuid, p_payment uuid, p_months integer)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221990000_refund_days.sql

CREATE OR REPLACE FUNCTION private.period_without(p_sub uuid, p_payment uuid, p_months integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;
