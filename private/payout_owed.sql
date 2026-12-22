-- private.payout_owed(p_space uuid, p_at timestamp with time zone)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221470000_mt03_owner_payouts.sql

CREATE OR REPLACE FUNCTION private.payout_owed(p_space uuid, p_at timestamp with time zone)
 RETURNS TABLE(payment_id uuid, amount_kobo bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with covered as (
    select i.payment_id, sum(i.amount_kobo) as kobo
      from public.space_payout_items i join public.space_payouts o on o.id = i.payout_id
     where i.space_id = p_space and o.status in ('prepared', 'approved', 'sending', 'paid')
     group by i.payment_id
  ), due as (
    select p.id, c.kobo as covered,
           case when p.status = 'success'
                then greatest(0, p.amount_kobo - coalesce(p.fees_kobo, 0)
                     - coalesce((select sum(r.amount_kobo) from public.refunds r where r.payment_id = p.id and r.status = 'processed'), 0))
                else 0 end as net
      from public.payments p left join covered c on c.payment_id = p.id
     where p.space_id = p_space and p.kind = 'membership' and p.currency = 'NGN' and not p.recorded_manually
       and (c.payment_id is not null or (p.status = 'success' and p.paid_at <= p_at - interval '7 days'))
  )
  select id, (net - coalesce(covered, 0))::bigint from due where net - coalesce(covered, 0) <> 0
$function$;
