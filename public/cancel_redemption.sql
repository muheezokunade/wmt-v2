-- public.cancel_redemption(p_redemption uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221510000_g05_coin_shop.sql

CREATE OR REPLACE FUNCTION public.cancel_redemption(p_redemption uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_row public.shop_redemptions;
begin
  select * into v_row from public.shop_redemptions where id = p_redemption and user_id = v_user;
  if v_row.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform 1 from public.shop_rewards where id = v_row.reward_id for update;
  select * into v_row from public.shop_redemptions where id = p_redemption for update;
  if v_row.status <> 'requested' then raise exception 'already_answered' using errcode = '22023'; end if;
  perform private.undo_redemption(v_row, 'cancelled', null, null);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_row.space_id, v_user, 'shop.cancelled', 'shop_redemptions', v_row.id, jsonb_build_object('coins', v_row.coins));
end;
$function$;
