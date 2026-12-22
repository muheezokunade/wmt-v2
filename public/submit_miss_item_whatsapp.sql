-- public.submit_miss_item_whatsapp(p_item uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221450000_d05c_whatsapp.sql

CREATE OR REPLACE FUNCTION public.submit_miss_item_whatsapp(p_item uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_item public.miss_items;
begin
  select * into v_item from public.miss_items where id = p_item and owner_id = v_user for update;
  if v_item.id is null or not private.is_member(v_item.space_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_item.status <> 'open' then raise exception 'not_open' using errcode = 'P0001'; end if;
  if v_item.kind = 'donation' then raise exception 'wrong_file' using errcode = 'P0001'; end if;
  if not coalesce((select miss_notes_whatsapp from public.space_settings where space_id = v_item.space_id), false) then
    raise exception 'whatsapp_off' using errcode = 'P0001';
  end if;
  update public.miss_items set status = 'submitted', submitted_via = 'whatsapp', file_id = null, submitted_at = private.rules_now(), note = null
   where id = p_item;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_item.space_id, v_user, 'miss_item.sent_on_whatsapp', 'miss_items', p_item, jsonb_build_object('kind', v_item.kind, 'day', v_item.day));
end;
$function$;
