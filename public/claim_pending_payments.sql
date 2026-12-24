-- public.claim_pending_payments(p_limit integer)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221300000_ap08_pending_claim.sql
--   20270222410000_late_payments.sql

CREATE OR REPLACE FUNCTION public.claim_pending_payments(p_limit integer DEFAULT 20)
 RETURNS TABLE(reference text, attempts integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_now timestamptz := private.rules_now();
begin
  -- A lease only matters while its payment is still asked about; older ones are pruned.
  delete from private.payment_sweep_leases where claimed_at < now() - interval '3 days';
  return query
  with due as (
    select p.id, p.reference, p.created_at from public.payments p
      left join private.payment_sweep_leases l on l.payment_id = p.id
     where p.status = 'pending'
       and p.created_at <= v_now - interval '2 minutes'
       and p.created_at > v_now - interval '2 days'
       and (l.payment_id is null or l.lease_until <= now())
     order by (p.created_at > v_now - interval '30 minutes') desc, p.created_at, p.id
     limit least(greatest(coalesce(p_limit, 20), 1), 50)
       for update of p skip locked
  ), leased as (
    insert into private.payment_sweep_leases as l (payment_id, lease_until, attempts, claimed_at)
    select due.id, now() + case when due.created_at > v_now - interval '30 minutes' then interval '2 minutes' else (v_now - due.created_at) / 4 end, 1, now() from due
    on conflict (payment_id) do update
       set lease_until = excluded.lease_until, attempts = l.attempts + 1, claimed_at = excluded.claimed_at
    returning l.payment_id, l.attempts
  )
  select due.reference, leased.attempts from due join leased on leased.payment_id = due.id
   order by (due.created_at > v_now - interval '30 minutes') desc, due.created_at, due.id;
end;
$function$;
