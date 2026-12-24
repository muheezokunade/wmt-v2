-- private.community_post_card(p community_posts)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270127092000_community_feed.sql
--   20270220111000_posts_four_images.sql
--   20270221840000_post_saves.sql
--   20270222470000_hide_messages.sql

CREATE OR REPLACE FUNCTION private.community_post_card(p community_posts)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    'reply_count',(select count(*) from public.community_replies where post_id=p.id and hidden_at is null),
    -- HIDE: only the author still gets a hidden post, to be told so.
    'hidden',p.hidden_at is not null,
    'can_hide',private.may_hide(p.space_id,p.family_id,exists (select 1 from public.community_reports q where q.post_id=p.id)),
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
      from public.community_replies r where r.post_id=p.id and r.hidden_at is null order by r.created_at desc, r.id desc limit 1))
$function$;
