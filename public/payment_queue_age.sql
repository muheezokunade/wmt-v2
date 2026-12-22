-- public.payment_queue_age(p_job text)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221290000_ap08_payment_queue_age.sql
--   20270221300000_ap08_pending_claim.sql
--   20270222115000_renewal_once.sql
--   20270222150000_closed_group_renewals.sql

CREATE OR REPLACE FUNCTION public.payment_queue_age(p_job text)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_oldest timestamptz;
  v_now timestamptz;
begin
  if p_job = 'retries' then
    v_now := now();
    select min(w.retry_after) into v_oldest from public.webhook_events w
     where w.processed_at is null and w.signature_ok and w.event in ('charge.success', 'refund.processed', 'charge.dispute.resolve')
       and not private.webhook_final(w.result) and w.attempts < 5 and w.retry_after <= v_now;
  elsif p_job = 'renewals' then
    v_now := private.rules_now();
    select min(s.next_charge_at) into v_oldest from public.subscriptions s
     where s.status in ('active', 'past_due') and not s.cancel_at_period_end
       -- CLOSED-GROUP: only an open group's members are waiting to be renewed.
       and exists (select 1 from public.spaces sp where sp.id = s.space_id and sp.status = 'active')
       and exists (select 1 from public.memberships am where am.space_id = s.space_id and am.user_id = s.user_id and am.status = 'active')
       and s.next_charge_at is not null and s.next_charge_at <= v_now
       and not exists (select 1 from public.payments x
                        where x.space_id = s.space_id and x.user_id = s.user_id and x.kind = 'membership'
                          and x.status = 'pending'
                          and x.created_at > v_now - case when x.reference like 'wmt\_r%' then interval '1 day' else interval '1 hour' end);
  elsif p_job = 'sweep' then
    v_now := private.rules_now();
    select min(p.created_at) into v_oldest from public.payments p
      left join private.payment_sweep_leases l on l.payment_id = p.id
     where p.status = 'pending'
       and p.created_at <= v_now - interval '2 minutes'
       and p.created_at > v_now - interval '30 minutes'
       and (l.payment_id is null or l.lease_until <= now());
  else
    raise exception 'unknown_job' using errcode = '22023';
  end if;
  return case when v_oldest is null then null else greatest(floor(extract(epoch from v_now - v_oldest)), 0)::integer end;
end;
$function$;
