-- AUD-02 (re-audit, 17 Dec): fake voice notes.
--
-- Before: members could INSERT files rows straight through the API (a column grant plus files_insert),
-- with any size and length, and the files Worker took the length from the app's ?seconds=. The re-audit
-- cleared an overdue note with a row of size_bytes=1, duration_seconds=300 and no upload.
--
-- Now:
--   * Members can't insert files rows. Only the files Worker makes them, with the service role, after it
--     has checked who the member is: public.create_uploaded_file (the same membership, rate-limit and
--     feature-switch checks as before).
--   * The Worker works out the length itself and needs enough bytes for it (workers/files/src/duration.ts).
--   * files.stored_at: set once the bytes are in storage (public.file_stored); a row whose bytes never
--     arrived is removed (public.discard_uploaded_file). submit_miss_item only takes a stored file.
--   * Rows from before this migration, and rows the database writes itself, are taken as stored.

-- Existing rows, and rows the database itself writes (seeds, tests), count as stored. The Worker's
-- rows start empty here and are filled once the bytes are in storage.
alter table public.files add column stored_at timestamptz default now();

drop policy files_insert on public.files;
revoke insert on public.files from authenticated, anon;
revoke insert (space_id, kind, mime, size_bytes, duration_seconds, visibility) on public.files from authenticated, anon;

create function public.create_uploaded_file(p_id uuid, p_owner uuid, p_space uuid, p_kind text, p_mime text,
                                            p_size integer, p_seconds smallint, p_visibility text default 'private')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.files;
begin
  if not exists (select 1 from public.memberships m
                  where m.space_id = p_space and m.user_id = p_owner and m.status = 'active') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  insert into public.files (id, space_id, owner_id, kind, mime, size_bytes, duration_seconds, visibility, stored_at)
  values (p_id, p_space, p_owner, p_kind, p_mime, p_size, p_seconds, coalesce(p_visibility, 'private'), null)
  returning * into v_row;
  return jsonb_build_object('id', v_row.id, 'kind', v_row.kind, 'mime', v_row.mime, 'size_bytes', v_row.size_bytes,
                            'duration_seconds', v_row.duration_seconds, 'r2_key', v_row.r2_key, 'created_at', v_row.created_at);
end;
$$;

create function public.file_stored(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.files set stored_at = now() where id = p_id and stored_at is null
$$;

create function public.discard_uploaded_file(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.files where id = p_id and stored_at is null
$$;

revoke execute on function public.create_uploaded_file(uuid, uuid, uuid, text, text, integer, smallint, text),
  public.file_stored(uuid), public.discard_uploaded_file(uuid) from public, anon, authenticated;
grant execute on function public.create_uploaded_file(uuid, uuid, uuid, text, text, integer, smallint, text),
  public.file_stored(uuid), public.discard_uploaded_file(uuid) to service_role;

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
