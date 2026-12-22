-- public.note_store_dispute(p_reference text, p_note text)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221500000_g05b_store.sql

CREATE OR REPLACE FUNCTION public.note_store_dispute(p_reference text, p_note text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update public.store_orders set note = left('Dispute at Paystack: ' || coalesce(p_note, 'opened'), 300) where reference = p_reference;
  return case when found then 'noted' else 'unknown' end;
end;
$function$;
