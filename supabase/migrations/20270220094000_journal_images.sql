-- MG-01 (Dec-42, Dec-49): journal images move from the old app into v2 files. v2's journal had no
-- images, so this adds the place for them; the copy itself runs once, at the switch, with a
-- read-only credential for the old storage (docs/runbooks/migration-switch.md, step 7).
--   - files.kind 'journal_image' (JPEG, PNG or WebP, as the old 'journal-media' bucket allowed)
--   - journal_entries.image_file_ids: up to four, in order, as in the old app
--   - a journal image is seen by exactly who sees its entry (D-18), like a journal voice note
--   - the export brings each entry's image paths; the dry run counts them

alter table public.files drop constraint files_kind_check, drop constraint files_voice_has_duration;
alter table public.files add constraint files_kind_check
  check (kind in ('reflection_note','buddy_note','post_voice_note','community_voice_note','post_image','donation_proof','journal_note','journal_image')),
  add constraint files_voice_has_duration check ((kind in ('donation_proof','post_image','journal_image')) = (duration_seconds is null)),
  add constraint files_journal_image_type check (kind <> 'journal_image' or mime in ('image/jpeg','image/png','image/webp'));

alter table public.journal_entries
  add column image_file_ids uuid[] not null default '{}' check (cardinality(image_file_ids) <= 4);

drop policy files_select on public.files;
create policy files_select on public.files for select to authenticated using (
  owner_id = (select private.current_user_id())
  or (kind not in ('journal_note', 'journal_image') and private.has_role(space_id, '{owner,admin}'))
  or (kind = 'journal_note' and exists (
        select 1 from public.journal_entries j
         where j.voice_file_id = files.id and private.journal_shared_with_me(j.space_id, j.user_id, j.share_with)))
  or (kind = 'journal_image' and exists (
        select 1 from public.journal_entries j
         where files.id = any (j.image_file_ids) and private.journal_shared_with_me(j.space_id, j.user_id, j.share_with)))
);

-- The export's image paths (old 'journal-media' object names), per entry.
alter table migration.old_journal_entries add column image_paths text[] not null default '{}';

-- For the copy at the switch: record an old image as a file of the entry's author, attached to the
-- moved entry in its old place, and return where its bytes go. The r2_key is set by the files
-- table itself (a row never points at another object), so the copy uploads to the key this
-- returns. Safe to run again: the same old path gives the same file and key, so a failed upload
-- is simply retried.
create function migration.attach_journal_image(p_old_entry uuid, p_path text, p_mime text, p_bytes integer)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  e public.journal_entries;
  o migration.old_journal_entries;
  v_file uuid := migration.new_id('journal_images', p_path);
begin
  if v_file is null then
    select * into o from migration.old_journal_entries where id = p_old_entry;
    if o.id is null or not (p_path = any (o.image_paths)) then raise exception 'unknown_image' using errcode = '22023'; end if;
    select * into e from public.journal_entries where client_id = migration.stable_uuid('journal:' || p_old_entry);
    if e.id is null then raise exception 'entry_not_moved' using errcode = '22023'; end if;
    insert into public.files (space_id, owner_id, kind, r2_key, mime, size_bytes, created_at)
    values (e.space_id, e.user_id, 'journal_image', 'pending', p_mime, p_bytes, e.closed_at)
    returning id into v_file;
    perform migration.remember('journal_images', p_path, v_file);
    -- The entry's images so far, in their old order.
    update public.journal_entries j
       set image_file_ids = (
         select array_agg(im.new_id order by array_position(o.image_paths, im.old_id))
           from migration.id_map im
          where im.old_table = 'journal_images' and im.old_id = any (o.image_paths))
     where j.id = e.id;
  end if;
  return (select jsonb_build_object('file_id', f.id, 'r2_key', f.r2_key) from public.files f where f.id = v_file);
end;
$$;

-- What the copy will do: entries with images, and images, for moved members (counts only).
create function migration.journal_image_plan()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'entries_with_images', count(*) filter (where cardinality(e.image_paths) > 0),
    'images', coalesce(sum(cardinality(e.image_paths)), 0),
    'entries_moved_with_images', count(*) filter (where cardinality(e.image_paths) > 0 and exists (
        select 1 from public.journal_entries j where j.client_id = migration.stable_uuid('journal:' || e.id))),
    'images_attached', (select count(*) from migration.id_map where old_table = 'journal_images'))
  from migration.old_journal_entries e
  join migration.id_map u on u.old_table = 'users' and u.old_id = e.user_id::text
$$;

revoke execute on function migration.attach_journal_image(uuid, text, text, integer), migration.journal_image_plan()
  from public, anon, authenticated;
