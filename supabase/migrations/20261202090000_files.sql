-- F-07: files kept in Cloudflare R2 (01 Engineering Design 6 and 9).
--
-- One row per object in the private bucket wmt-v2-files. The files Worker (workers/files)
-- writes rows with the member's own sign-in, so RLS decides who may upload and who may get a
-- download link. The Worker holds only the R2 keys, never the Supabase service key.
--
-- r2_key is set here from the row's own Space, kind and id and cannot be chosen by the
-- client, so a row can never point at somebody else's object.

create table public.files (
  id                uuid primary key default gen_random_uuid(),
  space_id          uuid not null references public.spaces (id) on delete cascade,
  owner_id          uuid not null default private.current_user_id() references public.profiles (id) on delete cascade,
  kind              text not null check (kind in ('reflection_note', 'buddy_note', 'post_voice_note', 'donation_proof')),
  r2_key            text not null unique,
  mime              text not null check (mime in (
                      'audio/webm', 'audio/ogg', 'audio/mp4',          -- voice notes (Opus; AAC on older iPhones)
                      'image/jpeg', 'image/png', 'image/webp',          -- proofs, resized in the browser
                      'application/pdf')),
  size_bytes        integer not null check (size_bytes between 1 and 10485760),     -- 10 MB per file (01 9)
  duration_seconds  smallint check (duration_seconds between 1 and 300),            -- voice notes: 5 minutes at most
  starred           boolean not null default false,                                 -- starred voice notes are kept (F-14)
  retention_until   timestamptz,                                                    -- null: kept until F-14 sets it
  created_at        timestamptz not null default now(),
  constraint files_voice_has_duration check (
    (kind = 'donation_proof') = (duration_seconds is null)
  )
);

create index files_space_idx on public.files (space_id, created_at desc);
create index files_owner_idx on public.files (owner_id);
create index files_retention_idx on public.files (retention_until) where retention_until is not null;

-- The key and the retention date come from the server, whatever the client sends.
create function private.files_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- A member is always the owner of what they upload. With no signed-in user (the database
  -- owner, migrations, tests) the given owner stands; members cannot set owner_id at all.
  new.owner_id := coalesce(private.current_user_id(), new.owner_id);
  new.r2_key := new.space_id::text || '/' || new.kind || '/' || new.id::text;
  new.starred := false;
  -- Voice notes: 90 days unless starred. Donation proofs: 90 days after confirmation (set by A-01).
  new.retention_until := case when new.kind = 'donation_proof' then null else now() + interval '90 days' end;
  return new;
end;
$$;

create trigger files_before_insert before insert on public.files
  for each row execute function private.files_before_insert();

alter table public.files enable row level security;
revoke all on public.files from public, anon, authenticated;

-- Members upload into their own Space, as themselves.
grant insert (space_id, kind, mime, size_bytes, duration_seconds) on public.files to authenticated;
create policy files_insert on public.files for insert to authenticated
  with check (private.is_member(space_id) and owner_id = (select private.current_user_id()));

-- Who can see a file, and so get a link to it: the person who made it, and the Space's owner
-- and admins (they confirm missed-day notes and proofs, 07 C5). Buddy Family access to buddy
-- notes comes with D-07; post voice notes with the feed (G-*).
grant select on public.files to authenticated;
create policy files_select on public.files for select to authenticated
  using (
    owner_id = (select private.current_user_id())
    or private.has_role(space_id, '{owner,admin}')
  );

-- Starring a voice note keeps it past 90 days (01 9). Only the owner, only that column.
grant update (starred) on public.files to authenticated;
create policy files_update on public.files for update to authenticated
  using (owner_id = (select private.current_user_id()))
  with check (owner_id = (select private.current_user_id()));
