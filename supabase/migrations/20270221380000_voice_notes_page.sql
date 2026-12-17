-- Community > Voice notes (Muheez chose B, #27, 16 Dec, knowing that a list with names shows who missed
-- a day): every member's reflection and buddy notes recorded for the Space, newest first, with names.
--   * Only notes marked 'space' (20270221360000) that were handed in. Older, private ones never show.
--   * A note leaves the page when its author leaves the Space, and everywhere after 90 days, as before.
--   * A member can delete her own note; an owner or admin can remove any. From that moment nobody can
--     play it, and the nightly file retention deletes the recording itself. The missed day it was for
--     stays as it is: what was sent still counts, and an admin can ask for it again.
alter table public.files add column removed_at timestamptz;

-- Restrictive: it narrows every policy there is on files, for everyone, the author and admins too.
create policy files_not_removed on public.files as restrictive for select to authenticated using (removed_at is null);

create index files_space_voice_idx on public.files (space_id, created_at desc, id) where visibility = 'space' and removed_at is null;

-- 20 at a time. p_before and p_before_id are the last note of the page before.
create function public.space_voice_notes(p_space uuid, p_before timestamptz default null, p_before_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_result jsonb;
begin
  if not private.community_allowed(p_space) then raise exception 'community_unavailable' using errcode = '42501'; end if;
  with notes as (
    select f.id, f.kind, f.duration_seconds, f.created_at, f.owner_id, o.first_name as name, b.first_name as for_name
      from public.files f
      join public.memberships m on m.space_id = f.space_id and m.user_id = f.owner_id and m.status = 'active'
      join public.profiles o on o.id = f.owner_id
      join lateral (select i.member_id from public.miss_items i
                     where i.file_id = f.id and i.space_id = f.space_id and i.status in ('submitted', 'confirmed') limit 1) i on true
      left join public.profiles b on b.id = i.member_id and i.member_id <> f.owner_id
     where f.space_id = p_space and f.visibility = 'space' and f.removed_at is null
       and (f.starred or f.retention_until is null or f.retention_until > now())
       and (p_before is null or f.created_at < p_before or (f.created_at = p_before and f.id > p_before_id))
     order by f.created_at desc, f.id limit 21
  ), page as (select * from notes order by created_at desc, id limit 20)
  select jsonb_build_object(
    'notes', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'seconds', p.duration_seconds,
                         'recorded_at', p.created_at, 'name', nullif(p.name, ''), 'for_name', nullif(p.for_name, ''),
                         'mine', p.owner_id = v_user) order by p.created_at desc, p.id) from page p), '[]'::jsonb),
    'more', (select count(*) > 20 from notes),
    'can_remove', private.has_role(p_space, '{owner,admin}'))
    into v_result;
  return v_result;
end;
$$;

create function public.delete_voice_note(p_file uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  f public.files;
begin
  select * into f from public.files where id = p_file and kind in ('reflection_note', 'buddy_note') for update;
  -- The same answer for a note that isn't there, one from another Space, and someone else's.
  if f.id is null or v_user is null or not private.is_member(f.space_id)
     or not (f.owner_id = v_user or (f.visibility = 'space' and private.has_role(f.space_id, '{owner,admin}'))) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if f.removed_at is not null then return; end if;
  update public.files set removed_at = now(), starred = false, retention_until = now() where id = f.id;
  update public.miss_items set file_id = null where file_id = f.id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (f.space_id, v_user, case when f.owner_id = v_user then 'voice_note.deleted' else 'voice_note.removed' end, 'files', f.id,
          jsonb_build_object('kind', f.kind, 'owner_id', f.owner_id));
end;
$$;

revoke execute on function public.space_voice_notes(uuid, timestamptz, uuid), public.delete_voice_note(uuid) from public, anon;
grant execute on function public.space_voice_notes(uuid, timestamptz, uuid), public.delete_voice_note(uuid) to authenticated;
