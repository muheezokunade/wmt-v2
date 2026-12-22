-- public.renewal_failed(p_reference text, p_reason text)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270120090000_renewals.sql

CREATE OR REPLACE FUNCTION public.renewal_failed(p_reference text, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  p public.payments;
  v_sub uuid;
begin
  update public.payments set status = 'failed', gateway_response = left(p_reason, 200)
   where reference = p_reference and status = 'pending'
  returning * into p;
  if p.id is null then return; end if;
  update public.invoices set status = 'void' where id = p.invoice_id and status = 'open'
  returning subscription_id into v_sub;
  if v_sub is not null then perform private.renewal_missed(v_sub, p_reason); end if;
end;
$function$;
