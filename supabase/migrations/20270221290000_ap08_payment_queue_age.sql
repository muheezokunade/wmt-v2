-- AP-08 (#296): how long the oldest due item of each payments job has waited, so the Worker can log
-- queue age next to its claim size and duration. Read-only: it changes no claim function and claims
-- nothing. Each branch mirrors the WHERE clause of the function that claims that queue:
--   retries   due_webhook_retries        (now(), like the claim)
--   renewals  claim_renewals             (the rules clock, like the claim)
--   sweep     pending_payments_to_verify (the rules clock, like the claim)
-- Returns whole seconds, or null when nothing is due.
create function public.payment_queue_age(p_job text)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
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
       and s.next_charge_at is not null and s.next_charge_at <= v_now
       and not exists (select 1 from public.payments x
                        where x.space_id = s.space_id and x.user_id = s.user_id and x.kind = 'membership'
                          and x.status = 'pending'
                          and x.created_at > v_now - case when x.reference like 'wmt\_r%' then interval '1 day' else interval '1 hour' end);
  elsif p_job = 'sweep' then
    v_now := private.rules_now();
    select min(p.created_at) into v_oldest from public.payments p
     where p.status = 'pending'
       and p.created_at <= v_now - interval '2 minutes'
       and p.created_at > v_now - interval '30 minutes';
  else
    raise exception 'unknown_job' using errcode = '22023';
  end if;
  return case when v_oldest is null then null else greatest(floor(extract(epoch from v_now - v_oldest)), 0)::integer end;
end;
$$;
revoke execute on function public.payment_queue_age(text) from public, anon, authenticated;
grant execute on function public.payment_queue_age(text) to service_role;
