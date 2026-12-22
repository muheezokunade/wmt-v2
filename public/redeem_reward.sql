-- public.redeem_reward(p_reward uuid, p_coins integer, p_option text, p_delivery text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221510000_g05_coin_shop.sql

CREATE OR REPLACE FUNCTION public.redeem_reward(p_reward uuid, p_coins integer, p_option text DEFAULT NULL::text, p_delivery text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  v_option text := nullif(btrim(coalesce(p_option, '')), '');
  v_delivery text := nullif(btrim(coalesce(p_delivery, '')), '');
  r public.shop_rewards;
  v_balance integer;
  v_month date;
  v_id uuid;
  o record;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  -- The reward, then her balance: the order a decline and a cancel take them in too.
  select * into r from public.shop_rewards where id = p_reward for update;
  if r.id is null or not private.is_member(r.space_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not private.coin_shop_open(r.space_id) then perform private.feature_refuse('coin_shop'); end if;
  if not r.shown then raise exception 'not_found' using errcode = 'P0002'; end if;
  if r.coins is distinct from p_coins then raise exception 'price_changed' using errcode = '22023'; end if;
  if r.stock < 1 then raise exception 'sold_out' using errcode = '22023'; end if;
  if cardinality(r.options) > 0 and (v_option is null or not v_option = any (r.options)) then
    raise exception 'option_required' using errcode = '22023';
  end if;
  if r.physical and v_delivery is null then raise exception 'delivery_required' using errcode = '22023'; end if;
  if char_length(v_delivery) > 300 then raise exception 'delivery_too_long' using errcode = '22023'; end if;
  if r.min_rank > coalesce((select max(rank) from public.member_belts where space_id = r.space_id and user_id = v_user), 0) then
    raise exception 'belt_needed' using errcode = '22023';
  end if;
  if exists (select 1 from private.overdue_items(r.space_id, v_user, v_now)) then raise exception 'something_overdue' using errcode = '22023'; end if;

  v_balance := private.lock_coin_balance(r.space_id, v_user);
  v_month := private.shop_month(r.space_id, v_user);
  if exists (select 1 from public.shop_redemptions where space_id = r.space_id and user_id = v_user and month = v_month
              and status in ('requested', 'approved', 'handed_over')) then
    raise exception 'one_a_month' using errcode = '22023';
  end if;
  if v_balance < r.coins then raise exception 'not_enough_coins' using errcode = '22023'; end if;

  insert into public.shop_redemptions (space_id, user_id, reward_id, reward_name, coins, option, delivery, month, requested_at)
  values (r.space_id, v_user, r.id, r.name, r.coins, case when cardinality(r.options) > 0 then v_option end,
          case when r.physical then v_delivery end, v_month, v_now)
  returning id into v_id;
  update public.shop_rewards set stock = stock - 1, updated_at = now() where id = r.id;
  perform private.settle('coin_ledger', r.space_id, v_user, 'shop:' || v_id, -r.coins, left('Coin shop: ' || r.name, 100),
                         (v_now at time zone private.member_time_zone(r.space_id, v_user))::date);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (r.space_id, v_user, 'shop.requested', 'shop_redemptions', v_id, jsonb_build_object('reward_id', r.id, 'coins', r.coins));
  for o in select m.user_id from public.memberships m
            where m.space_id = r.space_id and m.role in ('owner', 'admin') and m.status = 'active' and m.user_id <> v_user loop
    perform private.queue_notification(r.space_id, o.user_id, 'system',
      left(coalesce((select first_name from public.profiles where id = v_user), 'A member') || ' asked for a reward', 80),
      left(r.name || ', for ' || r.coins || ' coins.', 200), '/admin/shop', 'shop:' || v_id);
  end loop;
  return v_id;
end;
$function$;
