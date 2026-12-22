-- public.review_miss_item(p_item uuid, p_accept boolean, p_note text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261211090000_missed_days.sql
--   20270221191000_f18_03_miss_item_lock.sql
--   20270221340000_d05_missed_day_gaps.sql
--   20270221450000_d05c_whatsapp.sql
--   20270221580000_aud2_03_whatsapp_late.sql

CREATE OR REPLACE FUNCTION public.review_miss_item(p_item uuid, p_accept boolean, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_item public.miss_items;
begin
  -- F18-03: lock the item, so a bail-out or a second reviewer at the same moment waits and the
  -- status below is checked against what they did.
  select * into v_item from public.miss_items where id = p_item for update;
  if v_item.id is null or not private.has_role(v_item.space_id, '{owner,admin}') or v_item.owner_id = v_user then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_item.status <> 'submitted' then raise exception 'not_submitted' using errcode = 'P0001'; end if;
  if p_accept then
    -- AUD2-03: a WhatsApp note counts from here, so its time is the rules clock's (the same as now() outside tests).
    update public.miss_items set status = 'confirmed', confirmed_by = v_user,
           confirmed_at = case when v_item.submitted_via = 'whatsapp' then private.rules_now() else now() end
     where id = p_item;
    if v_item.kind = 'donation' and v_item.file_id is not null then
      perform private.set_file_retention_from_confirmation(v_item.file_id, now());
    end if;
  else
    update public.miss_items set status = 'open', submitted_at = null, note = nullif(btrim(p_note), '') where id = p_item;
    -- D-05: tell them. Past the deadline this blocks ticking at once, and nothing said so. Not urgent,
    -- so it waits for quiet hours to end. Once per time they're asked; the admin's note stays in the app.
    perform private.queue_notification(v_item.space_id, v_item.owner_id, 'deadline', 'Please send it again',
      case v_item.kind when 'donation' then 'An admin asked you to upload your donation proof again. Open it to see why.'
                       else 'An admin asked you to redo your voice note. Open it to see why.' end,
      '/today/item/' || v_item.id, 'item-again:' || v_item.id || ':' || extract(epoch from v_item.submitted_at)::text);
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_item.space_id, v_user, case when p_accept then 'miss_item.confirmed' else 'miss_item.asked_again' end,
          'miss_items', p_item, jsonb_build_object('kind', v_item.kind, 'member', v_item.member_id, 'day', v_item.day,
                                                   'note', nullif(btrim(p_note), '')));
end;
$function$;
