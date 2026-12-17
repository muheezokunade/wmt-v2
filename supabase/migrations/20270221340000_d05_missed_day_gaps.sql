-- D-05, two gaps in the missed-day flow (#27, 16 Dec):
--   1. One uploaded file could clear several items: submit_miss_item checked whose file it was, its
--      kind and its length, not whether it had already been handed in for another missed day.
--   2. When an admin asked for an item again, the member wasn't told, though past the deadline that
--      blocks ticking at once.
-- Both functions are otherwise as F18-03 left them; their grants are unchanged.

CREATE OR REPLACE FUNCTION public.submit_miss_item(p_item uuid, p_file uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_item public.miss_items;
  v_file public.files;
begin
  -- F18-03: lock the item, so a bail-out or review at the same moment waits and is then re-checked.
  select * into v_item from public.miss_items where id = p_item and owner_id = v_user for update;
  if v_item.id is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_item.status <> 'open' then raise exception 'not_open' using errcode = 'P0001'; end if;
  -- D-05: one file clears one item. The file is locked too, so two items can't take it at once.
  -- Sending the same file again for the same item (an admin asked again) is still allowed.
  select * into v_file from public.files where id = p_file and owner_id = v_user and space_id = v_item.space_id for update;
  if v_file.id is null then raise exception 'wrong_file' using errcode = 'P0001'; end if;
  if v_file.kind <> (case v_item.kind when 'donation' then 'donation_proof' else v_item.kind::text end) then
    raise exception 'wrong_file' using errcode = 'P0001';
  end if;
  if v_item.min_seconds is not null and coalesce(v_file.duration_seconds, 0) < v_item.min_seconds then
    raise exception 'too_short' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.miss_items i where i.file_id = p_file and i.id <> p_item) then
    raise exception 'file_already_used' using errcode = 'P0001';
  end if;
  update public.miss_items set status = 'submitted', file_id = p_file, submitted_at = now(), note = null where id = p_item;
end;
$function$;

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
    update public.miss_items set status = 'confirmed', confirmed_at = now(), confirmed_by = v_user where id = p_item;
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
