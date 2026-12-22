-- public.decide_payout(p_payout uuid, p_approve boolean, p_note text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221470000_mt03_owner_payouts.sql

CREATE OR REPLACE FUNCTION public.decide_payout(p_payout uuid, p_approve boolean, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  o public.space_payouts;
begin
  -- Cancelling only puts the money back to owed, so whoever prepares can do that too.
  if not private.is_platform_staff(case when p_approve is false then '{approver,preparer}'::text[] else '{approver}'::text[] end) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_approve and not private.payouts_on() then raise exception 'payouts_off' using errcode = 'P0001'; end if;
  select * into o from public.space_payouts where id = p_payout for update;
  if o.id is null then raise exception 'payout_not_found' using errcode = 'P0001'; end if;
  if p_approve then
    if o.status <> 'prepared' then raise exception 'payout_not_prepared' using errcode = 'P0001'; end if;
    if o.prepared_by = v_user then raise exception 'needs_second_person' using errcode = 'P0001'; end if;
    if private.owns_space(o.space_id, v_user) then raise exception 'own_payout' using errcode = 'P0001'; end if;
    -- A refund since it was prepared would make it too much.
    if exists (select 1 from private.payout_owed(o.space_id, private.rules_now()) where amount_kobo < 0) then raise exception 'payout_changed' using errcode = 'P0001'; end if;
    update public.space_payouts set status = 'approved', approved_by = v_user, approved_at = now() where id = p_payout;
  else
    if o.status not in ('prepared', 'approved') then raise exception 'payout_already_sent' using errcode = 'P0001'; end if;
    update public.space_payouts set status = 'cancelled', finished_at = now(), detail = left(nullif(btrim(p_note), ''), 300) where id = p_payout;
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (o.space_id, v_user, case when p_approve then 'payout.approved' else 'payout.cancelled' end, 'space_payouts', p_payout,
          jsonb_build_object('amount_kobo', o.amount_kobo, 'note', nullif(btrim(p_note), '')));
end;
$function$;
