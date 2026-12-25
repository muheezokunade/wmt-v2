-- public.admin_settle_membership_exit(p_space uuid, p_exit uuid, p_settlement text, p_note text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270202130000_admin_payments.sql
--   20270222800000_owner_only.sql

CREATE OR REPLACE FUNCTION public.admin_settle_membership_exit(p_space uuid, p_exit uuid, p_settlement text, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid := private.current_user_id(); v_amount bigint; v_note text := btrim(p_note);
begin
  perform private.require_owner(p_space); /* OWNER-ONLY */
  if p_settlement is null or p_settlement not in ('collected', 'waived') or v_note is null or length(v_note) not between 3 and 300 then
    raise exception 'exit_settlement_details_required' using errcode = '22023';
  end if;
  if p_settlement = 'waived' and not private.has_role(p_space, '{owner}') then
    raise exception 'owner_required' using errcode = '42501';
  end if;
  update public.membership_exits e set settled_at = private.rules_now(), settled_by = u, settlement_note = v_note
    where e.id = p_exit and e.space_id = p_space and e.amount_kobo > 0 and e.settled_at is null
    returning e.amount_kobo into v_amount;
  if v_amount is null then raise exception 'exit_unavailable' using errcode = '22023'; end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, u, 'membership.exit_fee_settled', 'membership_exits', p_exit,
    jsonb_build_object('settlement', p_settlement, 'amount_kobo', v_amount, 'note', v_note));
end $function$;
