-- public.submit_miss_item(p_item uuid, p_file uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261211090000_missed_days.sql
--   20270221191000_f18_03_miss_item_lock.sql
--   20270221340000_d05_missed_day_gaps.sql
--   20270221420000_voice_notes_page.sql
--   20270221450000_d05c_whatsapp.sql
--   20270221455000_aud02_files_by_worker.sql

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
  -- D-05c: a note she said she sent on WhatsApp can still be recorded here while nobody has checked it.
  if v_item.status <> 'open' and not (v_item.status = 'submitted' and v_item.submitted_via = 'whatsapp') then
    raise exception 'not_open' using errcode = 'P0001';
  end if;
  -- D-05: one file clears one item. The file is locked too, so two items can't take it at once.
  -- Sending the same file again for the same item (an admin asked again) is still allowed.
  select * into v_file from public.files where id = p_file and owner_id = v_user and space_id = v_item.space_id for update;
  -- A deleted note can't be handed in again: deleting it emptied file_id, so the check below can't see it was used.
  if v_file.id is null or v_file.removed_at is not null then raise exception 'wrong_file' using errcode = 'P0001'; end if;
  -- AUD-02: only a file the files Worker made and stored (its bytes are in storage) counts.
  if v_file.stored_at is null then raise exception 'wrong_file' using errcode = 'P0001'; end if;
  if v_file.kind <> (case v_item.kind when 'donation' then 'donation_proof' else v_item.kind::text end) then
    raise exception 'wrong_file' using errcode = 'P0001';
  end if;
  if v_item.min_seconds is not null and coalesce(v_file.duration_seconds, 0) < v_item.min_seconds then
    raise exception 'too_short' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.miss_items i where i.file_id = p_file and i.id <> p_item) then
    raise exception 'file_already_used' using errcode = 'P0001';
  end if;
  update public.miss_items set status = 'submitted', submitted_via = 'app', file_id = p_file, submitted_at = now(), note = null where id = p_item;
end;
$function$;
