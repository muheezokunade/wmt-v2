-- public.reserve_admin_refund(p_space uuid, p_payment uuid, p_actor uuid, p_reason text)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270202130000_admin_payments.sql
--   20270222800000_owner_only.sql

CREATE OR REPLACE FUNCTION public.reserve_admin_refund(p_space uuid, p_payment uuid, p_actor uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p public.payments; r public.refunds; v_id uuid := gen_random_uuid();
begin
  if not exists (select from public.memberships where space_id = p_space and user_id = p_actor
    and status = 'active' and role = 'owner') then /* OWNER-ONLY */ raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) not between 3 and 300 then raise exception 'refund_reason_required' using errcode = '22023'; end if;
  select * into p from public.payments where space_id = p_space and id = p_payment for update;
  if not found or p.status <> 'success' or p.recorded_manually or p.paystack_id is null or p.kind <> 'membership'
    or exists (select from public.refunds f where f.payment_id = p.id and f.status = 'processed')
  then raise exception 'payment_not_refundable' using errcode = '22023'; end if;
  select * into r from public.refunds where payment_id = p.id and status = 'pending' order by created_at desc limit 1;
  if r.id is null then
    insert into public.refunds (id, space_id, payment_id, amount_kobo, reason, requested_by, request_reference)
    values (v_id, p_space, p_payment, p.amount_kobo, 'refund', p_actor, 'wmt_refund_' || replace(v_id::text, '-', ''))
    returning * into r;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (p_space, p_actor, 'payment.refund_requested', 'payments', p.id,
      jsonb_build_object('reference', r.request_reference, 'amount_kobo', r.amount_kobo, 'reason', btrim(p_reason)));
  end if;
  return jsonb_build_object('request', r.request_reference, 'payment_reference', p.reference,
    'payment_id', p.paystack_id, 'currency', p.currency, 'amount', r.amount_kobo,
    'provider_status', r.provider_status);
end $function$;
