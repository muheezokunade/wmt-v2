-- public.bail_out_miss_item(p_item uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261211090000_missed_days.sql
--   20270221142000_f04_coin_guard.sql

CREATE OR REPLACE FUNCTION public.bail_out_miss_item(p_item uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_item public.miss_items;
  v_cost integer;
begin
  select * into v_item from public.miss_items where id = p_item and owner_id = v_user for update;
  if v_item.id is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_item.kind = 'buddy_note' then raise exception 'no_bail_out' using errcode = 'P0001'; end if;
  if v_item.status not in ('open', 'submitted') then raise exception 'not_open' using errcode = 'P0001'; end if;
  v_cost := case v_item.kind when 'reflection_note' then 100 else 50 end;
  if private.lock_coin_balance(v_item.space_id, v_user) < v_cost then
    raise exception 'not_enough_coins' using errcode = 'P0001';
  end if;
  -- Through settle, so a bail-out after a refund (the item voided, then opened again) is a new
  -- correction row rather than a clash on the ledger key.
  perform private.settle('coin_ledger', v_item.space_id, v_user, 'bail:' || v_item.id, -v_cost,
          case v_item.kind when 'reflection_note' then 'Bail-out: voice note' else 'Bail-out: donation' end,
          v_item.day);
  update public.miss_items set status = 'bailed_out', bailed_at = now() where id = p_item;
  return v_cost;
end;
$function$;
