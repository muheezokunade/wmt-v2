-- public.record_webhook_event(p_event text, p_key text, p_signature_ok boolean, p_payload jsonb)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20261230090000_payment_webhooks.sql

CREATE OR REPLACE FUNCTION public.record_webhook_event(p_event text, p_key text, p_signature_ok boolean, p_payload jsonb)
 RETURNS TABLE(id uuid, is_new boolean, process boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_id uuid;
begin
  insert into public.webhook_events (event, event_key, signature_ok, payload, retry_after)
  values (p_event, p_key, p_signature_ok, p_payload, now() + interval '2 minutes')
  on conflict (provider, event_key) do nothing
  returning public.webhook_events.id into v_id;
  if v_id is not null then
    id := v_id; is_new := true; process := p_signature_ok;
    return next;
    return;
  end if;
  is_new := false;
  update public.webhook_events w set retry_after = now() + interval '2 minutes'
   where w.provider = 'paystack' and w.event_key = p_key and w.signature_ok
     and not private.webhook_final(w.result) and w.attempts < 5
     and (w.retry_after is null or w.retry_after <= now())
  returning w.id into v_id;
  if v_id is not null then
    id := v_id; process := true;
  else
    select w.id into id from public.webhook_events w where w.provider = 'paystack' and w.event_key = p_key;
    process := false;
  end if;
  return next;
end;
$function$;
