-- Dec-53 (Muheez, 6 Dec): the one old journal voice note moves with its entry, and the old app's rants move
-- into Community rants, keeping the author, date, text and anonymity, plus their images and voice notes.
-- As with journal images (Dec-49), the database side is here; the bytes are copied at the switch by a
-- script using the read-only storage access Muheez creates. These functions say where each file goes.
--
-- Old app (probe, 6 Dec): 118 rants, all active, 101 anonymous, 2 reposts; 6 with images (8 images, at
-- most 3 on one), 1 with a voice note; 3 longer than v2's 2,000 characters. 1 journal voice note.
-- A v2 post holds one file, so a rant keeps its voice note or its first image; any further images are
-- reported in migration.issues (rant_extra_image) for an admin, never silently dropped.

-- The old journal's voice note columns, at the end so the export's columns keep their order.
alter table migration.old_journal_entries
  add column audio_path text, add column audio_duration_seconds smallint, add column audio_mime_type text;

create table migration.old_rants (
  id uuid primary key, user_id uuid not null, text text not null, is_anonymous boolean not null, repost_of uuid,
  status text not null, created_at timestamptz not null, audio_path text, audio_duration_seconds smallint,
  audio_mime_type text, image_paths text[] not null default '{}');

-- A moved rant keeps its whole text, even past v2's 2,000 characters (new posts keep the limit).
alter table public.community_posts add column moved_from_old boolean not null default false;
alter table public.community_posts drop constraint community_posts_body_check;
alter table public.community_posts add constraint community_posts_body_check
  check (char_length(btrim(body)) between 2 and 2000 or (moved_from_old and char_length(btrim(body)) between 1 and 20000));

create function migration.run_rants(p_email text default null, p_cutover date default null)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_cutover date := coalesce(p_cutover, (private.rules_now() at time zone 'Africa/Lagos')::date);
  r record;
  v_id uuid;
  v_repost uuid;
  v_moved integer := 0;
  v_extra integer := 0;
begin
  if v_space is null then raise exception 'no WMT space'; end if;
  perform set_config('wmt.migrating', 'on', true);
  -- Originals before reposts, oldest first.
  for r in select o.*, im.new_id as uid
             from migration.old_rants o
             join migration.old_users u on u.id = o.user_id
             join migration.id_map im on im.old_table = 'users' and im.old_id = o.user_id::text
            where (p_email is null or lower(u.email) = lower(p_email))
              and (o.created_at at time zone 'Africa/Lagos')::date < v_cutover
            order by (o.repost_of is not null), o.created_at, o.id loop
    if r.status <> 'active' then
      perform migration.report('rant_not_active', 'rants', r.id::text, jsonb_build_object('status', r.status));
      continue;
    end if;
    if migration.new_id('rants', r.id::text) is not null then continue; end if;   -- moved already
    v_repost := null;
    if r.repost_of is not null then
      v_repost := migration.new_id('rants', r.repost_of::text);
      if v_repost is null then
        perform migration.report('rant_repost_original_not_moved', 'rants', r.id::text);
        continue;
      end if;
    end if;
    v_id := migration.stable_uuid('rant:' || r.id);
    insert into public.community_posts (id, space_id, author_id, kind, body, family_id, anonymous, created_at, repost_of, moved_from_old)
    values (v_id, v_space, r.uid, 'rant', coalesce(nullif(btrim(r.text), ''), '…'), null, r.is_anonymous, r.created_at, v_repost, true)
    on conflict do nothing;
    if not found then
      perform migration.report('rant_not_moved', 'rants', r.id::text, jsonb_build_object('reason', 'duplicate repost'));
      continue;
    end if;
    perform migration.remember('rants', r.id::text, v_id);
    v_moved := v_moved + 1;
    -- A post holds one file: the voice note, else the first image. Further images are reported.
    if cardinality(r.image_paths) > (case when nullif(r.audio_path, '') is null then 1 else 0 end) then
      for i in (case when nullif(r.audio_path, '') is null then 2 else 1 end) .. cardinality(r.image_paths) loop
        perform migration.report('rant_extra_image', 'rants', r.id::text || '#' || i, jsonb_build_object('path_index', i));
        v_extra := v_extra + 1;
      end loop;
    end if;
  end loop;
  perform set_config('wmt.migrating', 'off', true);
  return jsonb_build_object('rants_moved', v_moved, 'rant_images_not_moved', v_extra);
end;
$$;

-- run_records: everything it did before (renamed), then the rants.
alter function migration.run_records(text, date) rename to run_records_before_rants;
create function migration.run_records(p_email text default null, p_cutover date default null)
returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  return migration.run_records_before_rants(p_email, p_cutover) || migration.run_rants(p_email, p_cutover);
end;
$$;

-- For the copy at the switch: the rant's file (its voice note, or its first image) as a file of the
-- author, attached to the moved post, and the key its bytes go to. Safe to run again.
create function migration.attach_rant_file(p_old_rant uuid, p_path text, p_mime text, p_bytes integer)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  o migration.old_rants;
  p public.community_posts;
  v_voice boolean;
  v_file uuid := migration.new_id('rant_files', p_path);
begin
  if v_file is null then
    select * into o from migration.old_rants where id = p_old_rant;
    if o.id is null then raise exception 'unknown_rant' using errcode = '22023'; end if;
    v_voice := coalesce(p_path = nullif(o.audio_path, ''), false);
    if not v_voice and (nullif(o.audio_path, '') is not null or p_path is distinct from o.image_paths[1]) then
      raise exception 'not_the_rant_file' using errcode = '22023';     -- extra images aren't moved (reported)
    end if;
    select * into p from public.community_posts where id = migration.new_id('rants', p_old_rant::text);
    if p.id is null then raise exception 'rant_not_moved' using errcode = '22023'; end if;
    if p.file_id is not null then raise exception 'rant_has_file' using errcode = '22023'; end if;
    insert into public.files (space_id, owner_id, kind, r2_key, mime, size_bytes, duration_seconds, created_at)
    values (p.space_id, p.author_id, case when v_voice then 'community_voice_note' else 'post_image' end, 'pending', p_mime, p_bytes,
            case when v_voice then least(300, greatest(1, coalesce(o.audio_duration_seconds, 1))) end, p.created_at)
    returning id into v_file;
    perform migration.remember('rant_files', p_path, v_file);
    update public.community_posts set file_id = v_file where id = p.id;
  end if;
  return (select jsonb_build_object('file_id', f.id, 'r2_key', f.r2_key) from public.files f where f.id = v_file);
end;
$$;

-- For the copy at the switch: the old journal voice note as the moved entry's voice note.
create function migration.attach_journal_voice(p_old_entry uuid, p_path text, p_mime text, p_bytes integer)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  o migration.old_journal_entries;
  e public.journal_entries;
  v_file uuid := migration.new_id('journal_voice', p_path);
begin
  if v_file is null then
    select * into o from migration.old_journal_entries where id = p_old_entry;
    if o.id is null or p_path is distinct from nullif(o.audio_path, '') then raise exception 'unknown_voice_note' using errcode = '22023'; end if;
    select * into e from public.journal_entries where client_id = migration.stable_uuid('journal:' || p_old_entry);
    if e.id is null then raise exception 'entry_not_moved' using errcode = '22023'; end if;
    insert into public.files (space_id, owner_id, kind, r2_key, mime, size_bytes, duration_seconds, created_at)
    values (e.space_id, e.user_id, 'journal_note', 'pending', p_mime, p_bytes,
            least(300, greatest(1, coalesce(o.audio_duration_seconds, 1))), e.closed_at)
    returning id into v_file;
    perform migration.remember('journal_voice', p_path, v_file);
    update public.journal_entries set voice_file_id = v_file where id = e.id and voice_file_id is null;
  end if;
  return (select jsonb_build_object('file_id', f.id, 'r2_key', f.r2_key) from public.files f where f.id = v_file);
end;
$$;

-- What the copy will do (counts only), for the dry run's compare.
create function migration.media_plan()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'rant_voice_notes', (select count(*) from migration.old_rants where nullif(audio_path, '') is not null),
    'rant_first_images', (select count(*) from migration.old_rants where nullif(audio_path, '') is null and cardinality(image_paths) > 0),
    'rant_extra_images_reported', (select count(*) from migration.issues where kind = 'rant_extra_image'),
    'rant_files_attached', (select count(*) from migration.id_map where old_table = 'rant_files'),
    'journal_voice_notes', (select count(*) from migration.old_journal_entries where nullif(audio_path, '') is not null),
    'journal_voice_attached', (select count(*) from migration.id_map where old_table = 'journal_voice'))
$$;

revoke execute on function migration.run_rants(text, date), migration.run_records(text, date),
  migration.run_records_before_rants(text, date), migration.attach_rant_file(uuid, text, text, integer),
  migration.attach_journal_voice(uuid, text, text, integer), migration.media_plan() from public, anon, authenticated;
