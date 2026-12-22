-- public.prepare_payout(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221470000_mt03_owner_payouts.sql

CREATE OR REPLACE FUNCTION public.prepare_payout(p_space uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_id uuid;
  v_total bigint;
begin
  if not private.is_platform_staff('{approver,preparer}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not private.payouts_on() then raise exception 'payouts_off' using errcode = 'P0001'; end if;
  if (select slug from public.spaces where id = p_space) is not distinct from 'wmt' then raise exception 'own_space' using errcode = 'P0001'; end if;
  if private.owns_space(p_space, private.current_user_id()) then raise exception 'own_payout' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.space_payout_accounts where space_id = p_space) then raise exception 'no_account' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('mt03_payout:' || p_space::text, 0));
  if exists (select 1 from public.space_payouts where space_id = p_space and status in ('prepared', 'approved', 'sending')) then
    raise exception 'payout_open' using errcode = 'P0001';
  end if;
  -- One statement, so the amount is the sum of the very rows recorded with it.
  with owed as materialized (
    select * from private.payout_owed(p_space, private.rules_now())
  ), payout as (
    insert into public.space_payouts (space_id, amount_kobo, prepared_by)
    select p_space, sum(amount_kobo), private.current_user_id() from owed having coalesce(sum(amount_kobo), 0) > 0
    returning id, amount_kobo
  ), items as (
    insert into public.space_payout_items (payout_id, space_id, payment_id, amount_kobo)
    select payout.id, p_space, owed.payment_id, owed.amount_kobo from payout, owed
  )
  select id, amount_kobo into v_id, v_total from payout;
  if v_id is null then raise exception 'nothing_owed' using errcode = 'P0001'; end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'payout.prepared', 'space_payouts', v_id, jsonb_build_object('amount_kobo', v_total));
  return v_id;
end;
$function$;
