-- private.attach_admin_refund_to_reversal()
-- Can run it: only other database functions
-- Trigger: attach_admin_refund_to_reversal on refunds
-- Migrations that create or patch it:
--   20270202130000_admin_payments.sql

CREATE OR REPLACE FUNCTION private.attach_admin_refund_to_reversal()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id uuid;
begin
  if new.status <> 'processed' or new.reason is distinct from 'refund' or new.paystack_refund_id is null then return new; end if;
  select r.id into v_id from public.refunds r where r.payment_id = new.payment_id
    and r.request_reference is not null and r.status = 'pending'
    and (r.paystack_refund_id = new.paystack_refund_id or (r.paystack_refund_id is null and r.amount_kobo = new.amount_kobo))
    order by (r.paystack_refund_id is not null) desc, r.created_at limit 1;
  if v_id is null then return new; end if;
  update public.refunds set status = 'processed', provider_status = 'processed', processed_at = new.processed_at,
    paystack_refund_id = new.paystack_refund_id, amount_kobo = new.amount_kobo where id = v_id;
  return null;
end $function$;
