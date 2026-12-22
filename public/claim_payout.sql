-- public.claim_payout(p_payout uuid, p_actor uuid)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221470000_mt03_owner_payouts.sql

CREATE OR REPLACE FUNCTION public.claim_payout(p_payout uuid, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o public.space_payouts;
  a public.space_payout_accounts;
  v_again boolean := false;
begin
  if not private.staff_is(p_actor, '{approver}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into o from public.space_payouts where id = p_payout for update;
  if o.id is null then raise exception 'payout_not_found' using errcode = 'P0001'; end if;
  if o.status = 'sending' then
    v_again := true;
  else
    if not private.payouts_on() then raise exception 'payouts_off' using errcode = 'P0001'; end if;
    if o.status <> 'approved' then raise exception 'payout_not_approved' using errcode = 'P0001'; end if;
    if exists (select 1 from private.payout_owed(o.space_id, private.rules_now()) where amount_kobo < 0) then raise exception 'payout_changed' using errcode = 'P0001'; end if;
    select * into a from public.space_payout_accounts where space_id = o.space_id;
    if a.space_id is null then raise exception 'no_account' using errcode = 'P0001'; end if;
    if a.usable_from > private.rules_now() then raise exception 'account_too_new' using errcode = 'P0001'; end if;
    update public.space_payouts set status = 'sending', sent_at = now(), recipient_code = a.recipient_code, account_last4 = a.account_last4
     where id = p_payout returning * into o;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (o.space_id, p_actor, 'payout.sending', 'space_payouts', p_payout, jsonb_build_object('amount_kobo', o.amount_kobo, 'last4', o.account_last4));
  end if;
  return jsonb_build_object('reference', o.reference, 'amount_kobo', o.amount_kobo, 'currency', o.currency, 'recipient', o.recipient_code, 'again', v_again);
end;
$function$;
