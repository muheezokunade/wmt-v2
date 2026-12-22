-- public.check_payout_account(p_space uuid, p_actor uuid)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221470000_mt03_owner_payouts.sql

CREATE OR REPLACE FUNCTION public.check_payout_account(p_space uuid, p_actor uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.payouts_on() then raise exception 'payouts_off' using errcode = 'P0001'; end if;
  if not private.owns_space(p_space, p_actor) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if exists (select 1 from public.space_payouts where space_id = p_space and status in ('prepared', 'approved', 'sending')) then
    raise exception 'payout_open' using errcode = 'P0001';
  end if;
end;
$function$;
