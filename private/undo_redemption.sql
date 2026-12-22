-- private.undo_redemption(p_row shop_redemptions, p_status text, p_by uuid, p_note text)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221510000_g05_coin_shop.sql

CREATE OR REPLACE FUNCTION private.undo_redemption(p_row shop_redemptions, p_status text, p_by uuid, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.lock_coin_balance(p_row.space_id, p_row.user_id);
  update public.shop_redemptions set status = p_status, delivery = null, note = p_note, decided_by = p_by,
         decided_at = private.rules_now(), closed_at = private.rules_now()
   where id = p_row.id;
  update public.shop_rewards set stock = stock + 1, updated_at = now() where id = p_row.reward_id;
  perform private.settle('coin_ledger', p_row.space_id, p_row.user_id, 'shop:' || p_row.id, 0, left('Coin shop, returned: ' || p_row.reward_name, 85),
                         (private.rules_now() at time zone private.member_time_zone(p_row.space_id, p_row.user_id))::date);
end;
$function$;
