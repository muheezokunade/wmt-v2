-- public.coin_shop(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221510000_g05_coin_shop.sql

CREATE OR REPLACE FUNCTION public.coin_shop(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_month date;
begin
  if v_user is null or not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not private.coin_shop_open(p_space) then return jsonb_build_object('open', false); end if;
  v_month := private.shop_month(p_space, v_user);
  return jsonb_build_object(
    'open', true,
    'coins', coalesce((select coins from public.member_stats where space_id = p_space and user_id = v_user), 0),
    'rank', coalesce((select max(rank) from public.member_belts where space_id = p_space and user_id = v_user), 0),
    'overdue', exists (select 1 from private.overdue_items(p_space, v_user, private.rules_now())),
    'used_this_month', exists (select 1 from public.shop_redemptions where space_id = p_space and user_id = v_user
                                and month = v_month and status in ('requested', 'approved', 'handed_over')),
    'next_month', (v_month + interval '1 month')::date,
    'rewards', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'description', r.description, 'coins', r.coins,
                                  'min_rank', r.min_rank, 'stock', r.stock, 'options', to_jsonb(r.options), 'physical', r.physical) order by r.coins, r.name)
                           from public.shop_rewards r where r.space_id = p_space and r.shown), '[]'::jsonb),
    'mine', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'reward_name', m.reward_name, 'coins', m.coins, 'option', m.option,
                               'delivery', m.delivery, 'status', m.status, 'note', m.note, 'requested_at', m.requested_at) order by m.requested_at desc)
                        from (select * from public.shop_redemptions where space_id = p_space and user_id = v_user
                               order by requested_at desc limit 50) m), '[]'::jsonb));
end;
$function$;
