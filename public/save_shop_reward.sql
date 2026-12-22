-- public.save_shop_reward(p_space uuid, p_id uuid, p_name text, p_description text, p_coins integer, p_min_rank integer, p_stock integer, p_stock_was integer, p_options text[], p_physical boolean, p_shown boolean)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221510000_g05_coin_shop.sql

CREATE OR REPLACE FUNCTION public.save_shop_reward(p_space uuid, p_id uuid, p_name text, p_description text, p_coins integer, p_min_rank integer, p_stock integer, p_stock_was integer, p_options text[], p_physical boolean, p_shown boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_options text[] := coalesce((select array_agg(distinct btrim(o)) from unnest(p_options) o where btrim(o) <> ''), '{}');
  v_old public.shop_rewards;
  v_id uuid;
begin
  if not private.has_role(p_space, '{owner,admin}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  -- To get rewards ready before members see them: switch the shop on, and leave the Space's own shop module off.
  if not public.feature_enabled('coin_shop', p_space) then perform private.feature_refuse('coin_shop'); end if;
  -- In the order they were typed, each once.
  v_options := array(select o from unnest(v_options) o order by array_position(array(select btrim(x) from unnest(p_options) x), o));
  if exists (select 1 from unnest(v_options) o where char_length(o) > 30) then raise exception 'option_too_long' using errcode = '22023'; end if;
  if p_id is null then
    insert into public.shop_rewards (space_id, name, description, coins, min_rank, stock, options, physical, shown)
    values (p_space, btrim(p_name), btrim(coalesce(p_description, '')), p_coins, p_min_rank, p_stock, v_options, p_physical, p_shown)
    returning id into v_id;
  else
    select * into v_old from public.shop_rewards where id = p_id and space_id = p_space for update;
    if v_old.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
    if v_old.stock is distinct from p_stock_was then raise exception 'stock_changed' using errcode = '22023'; end if;
    update public.shop_rewards set name = btrim(p_name), description = btrim(coalesce(p_description, '')), coins = p_coins, min_rank = p_min_rank,
           stock = p_stock, options = v_options, physical = p_physical, shown = p_shown, updated_at = now()
     where id = p_id;
    v_id := p_id;
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_user, case when p_id is null then 'shop.reward_added' else 'shop.reward_changed' end, 'shop_rewards', v_id,
          jsonb_build_object('coins', p_coins, 'stock', p_stock, 'shown', p_shown, 'coins_before', v_old.coins, 'stock_before', v_old.stock));
  return v_id;
end;
$function$;
