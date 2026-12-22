-- public.save_payout_account(p_space uuid, p_actor uuid, p_bank_name text, p_account_name text, p_last4 text, p_recipient text)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221470000_mt03_owner_payouts.sql

CREATE OR REPLACE FUNCTION public.save_payout_account(p_space uuid, p_actor uuid, p_bank_name text, p_account_name text, p_last4 text, p_recipient text)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_from timestamptz := private.rules_now() + interval '24 hours';
  v_old text;
begin
  perform pg_advisory_xact_lock(hashtextextended('mt03_payout:' || p_space::text, 0));
  perform public.check_payout_account(p_space, p_actor);
  select account_last4 into v_old from public.space_payout_accounts where space_id = p_space;
  insert into public.space_payout_accounts (space_id, bank_name, account_name, account_last4, recipient_code, usable_from, updated_by)
  values (p_space, btrim(p_bank_name), btrim(p_account_name), p_last4, p_recipient, v_from, p_actor)
  on conflict (space_id) do update set bank_name = excluded.bank_name, account_name = excluded.account_name, account_last4 = excluded.account_last4,
    recipient_code = excluded.recipient_code, usable_from = excluded.usable_from, updated_by = excluded.updated_by, updated_at = now();
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, p_actor, 'payout_account.saved', 'space_payout_accounts', p_space, jsonb_build_object('from_last4', v_old, 'last4', p_last4, 'bank', btrim(p_bank_name), 'usable_from', v_from));
  return v_from;
end;
$function$;
