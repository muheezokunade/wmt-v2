-- public.payout_balance(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221470000_mt03_owner_payouts.sql

CREATE OR REPLACE FUNCTION public.payout_balance(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not (private.has_role(p_space, '{owner}') or private.is_platform_staff('{approver,preparer}')) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not private.payouts_on() then return null; end if;
  return jsonb_build_object(
    'owed_kobo', (select coalesce(sum(amount_kobo), 0) from private.payout_owed(p_space, private.rules_now())),
    'payments', (select count(*) from private.payout_owed(p_space, private.rules_now())),
    'paid_kobo', (select coalesce(sum(amount_kobo), 0) from public.space_payouts where space_id = p_space and status = 'paid'),
    'open', (select jsonb_build_object('id', id, 'amount_kobo', amount_kobo, 'status', status) from public.space_payouts where space_id = p_space and status in ('prepared', 'approved', 'sending')));
end;
$function$;
