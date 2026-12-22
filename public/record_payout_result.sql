-- public.record_payout_result(p_reference text, p_status text, p_amount_kobo bigint, p_transfer_code text, p_detail text)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221470000_mt03_owner_payouts.sql

CREATE OR REPLACE FUNCTION public.record_payout_result(p_reference text, p_status text, p_amount_kobo bigint, p_transfer_code text, p_detail text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o public.space_payouts;
  v_to text := case p_status when 'success' then 'paid' when 'failed' then 'failed' when 'reversed' then 'reversed' end;
begin
  select * into o from public.space_payouts where reference = p_reference for update;
  if o.id is null then return 'unknown'; end if;
  if v_to is null then return 'waiting'; end if;                                    -- pending, otp and the like
  if p_amount_kobo is distinct from o.amount_kobo then return 'amount_mismatch'; end if;
  if o.status = v_to then return 'already'; end if;
  -- Sent, then paid, failed or reversed; and paid can still be reversed. Anything else is written down, not acted on:
  -- a late "success" for one that failed could pay for what a newer payout already covers.
  if not (o.status = 'sending' or (o.status = 'paid' and v_to = 'reversed')) then
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (o.space_id, null, 'payout.unexpected', 'space_payouts', o.id, jsonb_build_object('status', o.status, 'paystack', p_status));
    return 'unexpected';
  end if;
  update public.space_payouts set status = v_to, finished_at = now(), transfer_code = coalesce(p_transfer_code, transfer_code), detail = left(p_detail, 300) where id = o.id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (o.space_id, null, 'payout.' || v_to, 'space_payouts', o.id, jsonb_build_object('amount_kobo', o.amount_kobo, 'detail', left(p_detail, 300)));
  return 'applied';
end;
$function$;
