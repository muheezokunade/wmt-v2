-- PAY-08 (audit, 6 Dec): "no case leaves a paid member without access for more than one minute". A payment
-- Paystack holds as paid but we never applied (the member closed the tab before verify, and the webhook
-- was lost) was only caught by the nightly report. The payments Worker now checks, every minute, the
-- pending payments started 2 to 30 minutes ago, verifies each with Paystack, and applies the paid ones
-- (apply_payment_success is idempotent, so a webhook arriving too changes nothing). Older ones are
-- left to the nightly reconciliation report.
create function public.pending_payments_to_verify(p_limit integer default 20)
returns table (reference text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.reference from public.payments p
   where p.status = 'pending'
     and p.created_at <= private.rules_now() - interval '2 minutes'
     and p.created_at > private.rules_now() - interval '30 minutes'
   order by p.created_at desc
   limit least(greatest(coalesce(p_limit, 20), 1), 50)
$$;

revoke execute on function public.pending_payments_to_verify(integer) from public, anon, authenticated;
grant execute on function public.pending_payments_to_verify(integer) to service_role;
