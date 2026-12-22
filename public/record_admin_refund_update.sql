-- public.record_admin_refund_update(p_request text, p_provider_id bigint, p_state text)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270202130000_admin_payments.sql

CREATE OR REPLACE FUNCTION public.record_admin_refund_update(p_request text, p_provider_id bigint, p_state text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.refunds;
begin
  if p_provider_id is null or p_provider_id <= 0 or p_state is null
    or p_state not in ('pending', 'processing', 'needs-attention', 'failed')
  then raise exception 'invalid_refund_state' using errcode = '22023'; end if;
  select rr.* into r from public.refunds rr join public.payments p on p.id = rr.payment_id
    where rr.request_reference is not null
      and (rr.request_reference = p_request or (p_request is null and rr.paystack_refund_id = p_provider_id))
    for update of p;
  if r.id is null or r.status <> 'pending' or (r.paystack_refund_id is not null and r.paystack_refund_id <> p_provider_id)
    or exists (select from public.refunds x where x.paystack_refund_id = p_provider_id and x.id <> r.id)
  then return; end if;
  update public.refunds set paystack_refund_id = p_provider_id, provider_status = case when p_state = 'pending' and r.provider_status in ('processing', 'needs-attention')
                           then r.provider_status else p_state end,
    status = case when p_state = 'failed' then 'failed' else 'pending' end
  where id = r.id and status = 'pending';
  if p_state = 'failed' then
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (r.space_id, null, 'payment.refund_failed', 'payments', r.payment_id,
      jsonb_build_object('reference', r.request_reference, 'amount_kobo', r.amount_kobo));
  end if;
end $function$;
