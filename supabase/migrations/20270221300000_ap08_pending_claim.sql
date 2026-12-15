-- AP-08 (#297): the pending-payment sweep (PAY-08) becomes a durable, fair claim.
--
-- Before: pending_payments_to_verify read a newest-first slice with no claim. Two overlapping runs
-- verified the same payments with Paystack, and with a steady backlog the oldest ones could stay
-- outside every slice until they left the 30-minute window. apply_payment_success is idempotent, so
-- the ledger was safe, but progress wasn't fair and Paystack was read again and again.
--
-- After: claim_pending_payments hands out the OLDEST eligible payments first, skips rows another
-- run is claiming (skip locked) and gives each one it hands out a 2-minute lease in a private table,
-- like the webhook-retry lease in due_webhook_retries. Overlapping runs get different payments; a
-- payment whose lease ran out (the run died, or Paystack didn't answer) is claimable again.
--
-- pending_payments_to_verify is left as it is, so the Worker that is live during the rollout keeps
-- working (docs/engineering/rules.md, "Database rollout"). Nothing is dropped.
create table private.payment_sweep_leases (
  payment_id  uuid primary key references public.payments (id) on delete cascade,
  lease_until timestamptz not null,
  attempts    integer not null default 1 check (attempts >= 1),
  claimed_at  timestamptz not null default now()
);
create index payment_sweep_leases_claimed_idx on private.payment_sweep_leases (claimed_at);
revoke all on private.payment_sweep_leases from public, anon, authenticated;

create function public.claim_pending_payments(p_limit integer default 20)
returns table (reference text, attempts integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := private.rules_now();
begin
  -- A lease only matters inside the 30-minute window; older rows are kept a day, then pruned.
  delete from private.payment_sweep_leases where claimed_at < now() - interval '1 day';
  return query
  with due as (
    select p.id, p.reference, p.created_at from public.payments p
      left join private.payment_sweep_leases l on l.payment_id = p.id
     where p.status = 'pending'
       and p.created_at <= v_now - interval '2 minutes'
       and p.created_at > v_now - interval '30 minutes'
       and (l.payment_id is null or l.lease_until <= now())
     order by p.created_at, p.id
     limit least(greatest(coalesce(p_limit, 20), 1), 50)
       for update of p skip locked
  ), leased as (
    insert into private.payment_sweep_leases as l (payment_id, lease_until, attempts, claimed_at)
    select due.id, now() + interval '2 minutes', 1, now() from due
    on conflict (payment_id) do update
       set lease_until = excluded.lease_until, attempts = l.attempts + 1, claimed_at = excluded.claimed_at
    returning l.payment_id, l.attempts
  )
  select due.reference, leased.attempts from due join leased on leased.payment_id = due.id
   order by due.created_at, due.id;
end;
$$;
revoke execute on function public.claim_pending_payments(integer) from public, anon, authenticated;
grant execute on function public.claim_pending_payments(integer) to service_role;
