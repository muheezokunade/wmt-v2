-- RANT-LINKEDIN (#27, Reviewer 20 Dec 06:25): the Rant feed as a LinkedIn-style feed.
--
-- 1. public.post_saves: a member's saved posts. RLS: own rows only; writes only through toggle_post_save.
-- 2. public.toggle_post_save(post): saves or unsaves a post the member can see; returns the new state.
-- 3. public.my_saved_posts(space): the member's saved posts that they can still see, newest saved first (50).
-- 4. private.community_post_card gains what the new card shows: 'saved', 'belt' (the author's top belt here),
--    'family_name' and 'newest_reply' ({author, body}). An anonymous post gets no belt and no family name, never:
--    a family is small enough to give the author away (as the photo layout already holds). Its author's own reply
--    shows as "Anonymous", as community_post's replies already do.
-- 5. public.community_feed takes p_kind 'all': Rant, Du'a, Wins and Good deeds together, newest first.

create table public.post_saves (
  user_id     uuid not null references public.profiles (id) on delete cascade,
  post_id     uuid not null references public.community_posts (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, post_id)
);
create index post_saves_user on public.post_saves (user_id, created_at desc);
alter table public.post_saves enable row level security;
revoke all on public.post_saves from public, anon, authenticated;
grant select on public.post_saves to authenticated;
create policy post_saves_own on public.post_saves for select to authenticated
  using (user_id = (select private.current_user_id()));

create function public.toggle_post_save(p_post uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_post public.community_posts;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  select * into v_post from public.community_posts where id = p_post;
  if not found or not private.visible_community_post(v_post) then
    raise exception 'post_not_found' using errcode = 'P0002';
  end if;
  delete from public.post_saves where user_id = v_user and post_id = p_post;
  if found then return false; end if;
  insert into public.post_saves (user_id, post_id) values (v_user, p_post);
  return true;
end
$$;
revoke execute on function public.toggle_post_save(uuid) from public, anon;
grant execute on function public.toggle_post_save(uuid) to authenticated;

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
    'reply_count',(select count(*) from public.community_replies where post_id=p.id),
    -- RANT-LINKEDIN.
    'saved',exists (select 1 from public.post_saves s where s.post_id=p.id and s.user_id=private.current_user_id()),
    'belt',case when not p.anonymous then (select b.belt from public.member_belts b
      where b.space_id=p.space_id and b.user_id=p.author_id order by b.rank desc limit 1) end,
    'family_name',case when not p.anonymous then (select bf.name from public.buddy_families bf
      where bf.id=private.current_family(p.author_id,p.space_id)) end,
    -- The author of an anonymous post replies as "Anonymous", as community_post's replies already do.
    'newest_reply',(select jsonb_build_object('author',case when p.anonymous and p.author_id=r.author_id then 'Anonymous'
        else coalesce((select first_name from public.profiles where id=r.author_id),'Member') end,
        'body',r.body)
      from public.community_replies r where r.post_id=p.id order by r.created_at desc, r.id desc limit 1))
$$;

create or replace function public.community_feed(p_space uuid,p_kind text,p_page integer,p_session uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  prompts text[] := array['What small kindness could you do today?','What helped you show up today?','What’s one win you want to remember?'];
  v_result jsonb;
begin
  if not private.community_allowed(p_space) then raise exception 'community_unavailable' using errcode='42501'; end if;
  if p_page is null or p_page not between 1 and 1000 then raise exception 'invalid_page' using errcode='22023'; end if;
  with posts as (
    select p,created_at,id from public.community_posts p where space_id=p_space
      and (kind=p_kind or (p_kind='all' and kind in ('rant','dua','wins','deeds')))
      and private.visible_community_post(p) order by created_at desc,id offset (p_page-1)*20 limit 21
  ), first_page as (select * from posts order by created_at desc,id limit 20)
  select jsonb_build_object('posts',coalesce((select jsonb_agg(private.community_post_card(p) order by created_at desc,id) from first_page),'[]'::jsonb),
    'more',(select count(*)>20 from posts),
    'can_moderate',private.has_role(p_space,'{owner,admin,moderator}'),
    'prompt',prompts[1+mod(abs(hashtext(coalesce(p_session::text,''))::bigint),cardinality(prompts))::int])
  into v_result;
  return v_result;
end $$;

create function public.my_saved_posts(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.community_allowed(p_space) then raise exception 'community_unavailable' using errcode='42501'; end if;
  return coalesce((
    select jsonb_agg(private.community_post_card(p) order by s.created_at desc, p.id)
      from (select * from public.post_saves where user_id = private.current_user_id() order by created_at desc limit 50) s
      join public.community_posts p on p.id = s.post_id
     where p.space_id = p_space and private.visible_community_post(p)), '[]'::jsonb);
end
$$;
revoke execute on function public.my_saved_posts(uuid) from public, anon;
grant execute on function public.my_saved_posts(uuid) to authenticated;
