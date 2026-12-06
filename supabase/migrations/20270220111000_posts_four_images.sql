-- Dec-54 (Muheez, 6 Dec): a Community post holds up to 4 photos, and moved rants keep all their images.
-- The post's first file stays in file_id (so every existing post, and voice notes, are unchanged); photos 2 to 4
-- go in extra_file_ids. The author adds them right after posting (add_community_post_images); community_media_at
-- serves photo n to those allowed to see the post; the card says how many photos there are.

alter table public.community_posts add column extra_file_ids uuid[] not null default '{}';
alter table public.community_posts add constraint community_posts_up_to_four_images check (cardinality(extra_file_ids) <= 3);

create function public.add_community_post_images(p_post uuid, p_files uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.community_posts;
begin
  select * into p from public.community_posts where id = p_post for update;
  if p.id is null or p.author_id is distinct from private.current_user_id() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p.created_at < now() - interval '10 minutes' then raise exception 'too_late' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.files f where f.id = p.file_id and f.kind = 'post_image') then
    raise exception 'not_a_photo_post' using errcode = 'P0001';
  end if;
  if cardinality(p.extra_file_ids) + coalesce(cardinality(p_files), 0) > 3 then raise exception 'four_at_most' using errcode = 'P0001'; end if;
  if exists (select 1 from unnest(p_files) as x(file_id)
              where not exists (select 1 from public.files f where f.id = x.file_id and f.owner_id = p.author_id
                                  and f.space_id = p.space_id and f.kind = 'post_image')
                 or x.file_id = p.file_id or x.file_id = any (p.extra_file_ids)) then
    raise exception 'wrong_file' using errcode = 'P0001';
  end if;
  update public.community_posts set extra_file_ids = extra_file_ids || p_files where id = p_post;
end;
$$;

create function public.community_media_at(p_post uuid, p_index integer)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('r2_key',f.r2_key,'mime',f.mime)
    from public.community_posts p
    join public.community_posts original on original.id=coalesce(p.repost_of,p.id)
    join public.files f on f.space_id=p.space_id
     and f.id = case when p_index = 0 then original.file_id else original.extra_file_ids[p_index] end
   where p.id=p_post and original.hidden_at is null and p.hidden_at is null
     and (
       private.visible_community_post(p)
       or (private.has_role(p.space_id,'{owner,admin,moderator}')
           and exists (select 1 from public.community_reports r where r.post_id=p.id and r.reviewed_at is null))
     )
$$;

create or replace function private.community_post_card(p public.community_posts)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id',p.id,'kind',p.kind,'body',p.body,'anonymous',p.anonymous,'family',p.family_id is not null,
    'author',case when not p.anonymous then coalesce((select first_name from public.profiles where id=p.author_id),'Member') end,
    'attachment', (select f.kind from public.community_posts original join public.files f on f.id=original.file_id
      where original.id=coalesce(p.repost_of,p.id)),
    -- Dec-54: how many photos the post has (1 to 4), for the card's gallery.
    'images', (select case when f.kind = 'post_image' then 1 + cardinality(original.extra_file_ids) else 0 end
      from public.community_posts original join public.files f on f.id=original.file_id where original.id=coalesce(p.repost_of,p.id)),
    'created_at',p.created_at,'repost',p.repost_of is not null,
    'me',p.author_id=private.current_user_id(),
    'followed',not p.anonymous and exists (select 1 from public.community_preferences f where f.space_id=p.space_id and f.user_id=private.current_user_id() and f.author_id=p.author_id and f.followed),
    'reaction_count',(select count(*) from public.community_reactions where post_id=p.id),
    'reacted',exists (select 1 from public.community_reactions where post_id=p.id and user_id=private.current_user_id()
       and (p.kind<>'dua' or reaction_day=private.member_date(p.space_id,private.current_user_id()))),
    'reply_count',(select count(*) from public.community_replies where post_id=p.id))
$$;

-- Moderators reviewing a reported photo post see every photo, so the queue says how many there are.
create or replace function public.community_review_queue(p_space uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_role(p_space,'{owner,admin,moderator}') then raise exception 'moderator_required' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(q) order by newest desc) from (
    select p.id,p.body,coalesce(a.first_name,'Member') as author,p.author_id,p.anonymous,
      (select f.kind from public.community_posts original join public.files f on f.id=original.file_id
        where original.id=coalesce(p.repost_of,p.id)) as attachment,
      (select case when f.kind = 'post_image' then 1 + cardinality(original.extra_file_ids) else 0 end
         from public.community_posts original join public.files f on f.id=original.file_id
        where original.id=coalesce(p.repost_of,p.id)) as images,
      array_agg(r.reason order by r.reported_at desc) as reasons,max(r.reported_at) as newest
    from public.community_posts p join public.community_reports r on r.post_id=p.id
    join public.profiles a on a.id=p.author_id
    where p.space_id=p_space and p.hidden_at is null and r.reviewed_at is null
    group by p.id,a.first_name order by max(r.reported_at) desc limit 50
  ) q),'[]'::jsonb);
end $$;

-- The rant move: up to 4 images move; only a 5th onwards (none today) is reported.
create or replace function migration.run_rants(p_email text default null, p_cutover date default null)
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
    -- Dec-54: a post holds 4 photos, so only a 5th image onwards (or any image beside a voice note) is reported.
    if cardinality(r.image_paths) > (case when nullif(r.audio_path, '') is null then 4 else 0 end) then
      for i in (case when nullif(r.audio_path, '') is null then 5 else 1 end) .. cardinality(r.image_paths) loop
        perform migration.report('rant_extra_image', 'rants', r.id::text || '#' || i, jsonb_build_object('path_index', i));
        v_extra := v_extra + 1;
      end loop;
    end if;
  end loop;
  perform set_config('wmt.migrating', 'off', true);
  return jsonb_build_object('rants_moved', v_moved, 'rant_images_not_moved', v_extra);
end;
$$;

create or replace function migration.attach_rant_file(p_old_rant uuid, p_path text, p_mime text, p_bytes integer)
returns jsonb
language plpgsql
set search_path = ''
as $fn$
declare
  o migration.old_rants;
  p public.community_posts;
  v_voice boolean;
  v_index integer;
  v_file uuid := migration.new_id('rant_files', p_path);
begin
  if v_file is null then
    select * into o from migration.old_rants where id = p_old_rant;
    if o.id is null then raise exception 'unknown_rant' using errcode = '22023'; end if;
    v_voice := coalesce(p_path = nullif(o.audio_path, ''), false);
    v_index := array_position(o.image_paths, p_path);
    if not v_voice and (v_index is null or v_index > 4 or nullif(o.audio_path, '') is not null) then
      raise exception 'not_the_rant_file' using errcode = '22023';
    end if;
    select * into p from public.community_posts where id = migration.new_id('rants', p_old_rant::text);
    if p.id is null then raise exception 'rant_not_moved' using errcode = '22023'; end if;
    if (v_voice or v_index = 1) and p.file_id is not null then raise exception 'rant_has_file' using errcode = '22023'; end if;
    insert into public.files (space_id, owner_id, kind, r2_key, mime, size_bytes, duration_seconds, created_at)
    values (p.space_id, p.author_id, case when v_voice then 'community_voice_note' else 'post_image' end, 'pending', p_mime, p_bytes,
            case when v_voice then least(300, greatest(1, coalesce(o.audio_duration_seconds, 1))) end, p.created_at)
    returning id into v_file;
    perform migration.remember('rant_files', p_path, v_file);
    if v_voice or v_index = 1 then
      update public.community_posts set file_id = v_file where id = p.id;
    else
      -- Photos 2 to 4, in their old order.
      update public.community_posts set extra_file_ids = (
        select coalesce(array_agg(im.new_id order by array_position(o.image_paths, im.old_id)), '{}')
          from migration.id_map im where im.old_table = 'rant_files' and im.old_id = any (o.image_paths[2:4]))
       where id = p.id;
    end if;
  end if;
  return (select jsonb_build_object('file_id', f.id, 'r2_key', f.r2_key) from public.files f where f.id = v_file);
end;
$fn$;

revoke execute on function public.add_community_post_images(uuid, uuid[]), public.community_media_at(uuid, integer) from public, anon;
grant execute on function public.add_community_post_images(uuid, uuid[]), public.community_media_at(uuid, integer) to authenticated;
