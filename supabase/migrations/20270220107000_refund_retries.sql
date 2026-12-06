-- PAY-03/PAY-08 (audit, 6 Dec): only charge.success was retried by the sweep. A refund or a lost dispute
-- whose verify failed, or that Paystack didn't show as reversed yet, waited for Paystack to resend it. They
-- are retried too now, like a charge: at most 5 attempts, 2 minutes apart. Applying them is idempotent
-- ('already' on a second go), and 'applied', 'already' and 'unknown' are final as before.
create or replace function public.due_webhook_retries(p_limit integer default 20)
returns table (id uuid, event text, payload jsonb)
language sql
security definer
set search_path = ''
as $$
  with due as (
    select w.id from public.webhook_events w
     where w.processed_at is null and w.signature_ok and w.event in ('charge.success', 'refund.processed', 'charge.dispute.resolve')
       and not private.webhook_final(w.result) and w.attempts < 5 and w.retry_after <= now()
     order by w.retry_after
     limit least(greatest(p_limit, 1), 100)
       for update skip locked
  )
  update public.webhook_events w set retry_after = now() + interval '2 minutes'
    from due where w.id = due.id
  returning w.id, w.event, w.payload
$$;
