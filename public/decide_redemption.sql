-- public.decide_redemption(p_redemption uuid, p_action text, p_note text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221510000_g05_coin_shop.sql

CREATE OR REPLACE FUNCTION public.decide_redemption(p_redemption uuid, p_action text, p_note text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_row public.shop_redemptions;
begin
  select * into v_row from public.shop_redemptions where id = p_redemption;
  if v_row.id is null or not private.has_role(v_row.space_id, '{owner,admin}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_row.user_id = v_user then raise exception 'your_own' using errcode = '42501'; end if;
  if char_length(v_note) > 300 then raise exception 'note_too_long' using errcode = '22023'; end if;
  perform 1 from public.shop_rewards where id = v_row.reward_id for update;
  select * into v_row from public.shop_redemptions where id = p_redemption for update;

  if p_action = 'approve' then
    if v_row.status <> 'requested' then raise exception 'already_answered' using errcode = '22023'; end if;
    update public.shop_redemptions set status = 'approved', note = v_note, decided_by = v_user, decided_at = private.rules_now() where id = v_row.id;
    perform private.queue_notification(v_row.space_id, v_row.user_id, 'system', 'Your reward is approved',
      left(v_row.reward_name || '.' || coalesce(' ' || v_note, ''), 200), '/you/shop', 'shop-approved:' || v_row.id);
  elsif p_action = 'decline' then
    if v_row.status not in ('requested', 'approved') then raise exception 'already_answered' using errcode = '22023'; end if;
    if v_note is null then raise exception 'note_required' using errcode = '22023'; end if;
    perform private.undo_redemption(v_row, 'declined', v_user, v_note);
    perform private.queue_notification(v_row.space_id, v_row.user_id, 'system', 'Your reward wasn''t approved',
      left('Your ' || v_row.coins || ' coins are back. ' || v_note, 200), '/you/shop', 'shop-declined:' || v_row.id);
  elsif p_action = 'handed_over' then
    if v_row.status <> 'approved' then raise exception 'not_approved' using errcode = '22023'; end if;
    update public.shop_redemptions set status = 'handed_over', delivery = null, closed_at = private.rules_now() where id = v_row.id;
  else
    raise exception 'invalid_action' using errcode = '22023';
  end if;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_row.space_id, v_user, 'shop.' || case p_action when 'approve' then 'approved' when 'decline' then 'declined' else 'handed_over' end,
          'shop_redemptions', v_row.id, jsonb_build_object('coins', v_row.coins, 'note', v_note));
  return (select status from public.shop_redemptions where id = v_row.id);
end;
$function$;
