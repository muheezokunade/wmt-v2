-- public.due_webhook_retries(p_limit integer)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20261230090000_payment_webhooks.sql
--   20270220107000_refund_retries.sql

CREATE OR REPLACE FUNCTION public.due_webhook_retries(p_limit integer DEFAULT 20)
 RETURNS TABLE(id uuid, event text, payload jsonb)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;
