-- private.kept_periods(p_sub uuid, p_except uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221990000_refund_days.sql

CREATE OR REPLACE FUNCTION private.kept_periods(p_sub uuid, p_except uuid)
 RETURNS TABLE(invoice_id uuid, period_start timestamp with time zone, period_end timestamp with time zone, months integer, imported boolean, started_when_paid boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select i.id, i.period_start, i.period_end, coalesce(m.interval_months, 1), i.subscription_id is null,
         exists (select 1 from public.payments q where q.user_id = s.user_id and q.space_id = s.space_id and q.paid_at = i.period_start)
    from public.subscriptions s
    join public.invoices i on i.space_id = s.space_id and i.user_id = s.user_id and i.kind = 'membership' and i.status = 'paid'
                          and (i.subscription_id = s.id or i.subscription_id is null) and i.period_start is not null and i.period_end is not null
    join public.payments p on p.invoice_id = i.id and p.status = 'success' and p.id <> p_except and not private.gave_no_month(p.id)
    left join public.member_plans m on m.id = p.plan_id
   where s.id = p_sub
$function$;
