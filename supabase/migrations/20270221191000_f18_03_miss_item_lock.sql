-- F18-03 (F-18 review, #271): submitting or reviewing a missed-day item could overwrite a bail-out.
--
-- bail_out_miss_item locks the item (FOR UPDATE), charges 100 or 50 coins and marks it bailed_out.
-- submit_miss_item and review_miss_item read the item without a lock, checked its status, and
-- then updated it without re-checking. So an admin confirming a submitted note at the moment the
-- member bails it out turned the bailed-out item into 'confirmed' with the coins still charged;
-- confirmed items are never voided, so when the day later counts the 100 coins are never refunded.
-- A submit from a second device at the moment of a bail-out did the same ('submitted', charged).
-- Two reviewers deciding at once could also overwrite each other.
--
-- Fix: both lock the item row before checking its status, as bail_out_miss_item does. Nothing
-- else changes; grants are kept by create or replace.

create or replace function public.submit_miss_item(p_item uuid, p_file uuid)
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
  select * into v_file from public.files where id = p_file and owner_id = v_user and space_id = v_item.space_id;
  if v_file.id is null then raise exception 'wrong_file' using errcode = 'P0001'; end if;
  if v_file.kind <> (case v_item.kind when 'donation' then 'donation_proof' else v_item.kind::text end) then
    raise exception 'wrong_file' using errcode = 'P0001';
  end if;
  if v_item.min_seconds is not null and coalesce(v_file.duration_seconds, 0) < v_item.min_seconds then
    raise exception 'too_short' using errcode = 'P0001';
  end if;
  update public.miss_items set status = 'submitted', file_id = p_file, submitted_at = now(), note = null where id = p_item;
end;
$function$;

create or replace function public.review_miss_item(p_item uuid, p_accept boolean, p_note text DEFAULT NULL::text)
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
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_item.space_id, v_user, case when p_accept then 'miss_item.confirmed' else 'miss_item.asked_again' end,
          'miss_items', p_item, jsonb_build_object('kind', v_item.kind, 'member', v_item.member_id, 'day', v_item.day,
                                                   'note', nullif(btrim(p_note), '')));
end;
$function$;
