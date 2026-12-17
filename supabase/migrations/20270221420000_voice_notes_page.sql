-- Community > Voice notes (Muheez chose B, #27, 16 Dec, knowing that a list with names shows who missed
-- a day): every member's reflection and buddy notes recorded for the Space, newest first, with names.
--   * Only notes marked 'space' (20270221360000) that were handed in. Older, private ones never show.
--   * A note leaves the page when its author leaves the Space, and everywhere after 90 days, as before.
--     A buddy note also drops the name of the person it was for once she has left.
--   * A member can delete her own note; an owner or admin can remove any. From that moment nobody can
--     open it (a link already open still plays, for at most the ten minutes links last), and the nightly
--     file retention deletes the recording itself. The missed day it was for stays as it is: what was
--     sent still counts, and an admin can ask for it again. The deleted note can't clear another day.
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
      left join public.memberships bm on bm.space_id = f.space_id and bm.user_id = i.member_id and bm.status = 'active' and i.member_id <> f.owner_id
      left join public.profiles b on b.id = bm.user_id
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

-- As 20270221340000 left it, plus the removed_at check. Its grants are unchanged.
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
  -- A deleted note can't be handed in again: deleting it emptied file_id, so the check below can't see it was used.
  if v_file.id is null or v_file.removed_at is not null then raise exception 'wrong_file' using errcode = 'P0001'; end if;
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

revoke execute on function public.space_voice_notes(uuid, timestamptz, uuid), public.delete_voice_note(uuid) from public, anon;
grant execute on function public.space_voice_notes(uuid, timestamptz, uuid), public.delete_voice_note(uuid) to authenticated;
