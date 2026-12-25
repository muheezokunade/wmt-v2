-- private.visible_community_post(p community_posts)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270127092000_community_feed.sql
--   20270222470000_hide_messages.sql
--   20270222810000_delete_my_post.sql

CREATE OR REPLACE FUNCTION private.visible_community_post(p community_posts)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(private.community_allowed(p.space_id) and p.deleted_at is null and (p.hidden_at is null or p.author_id=private.current_user_id())
    and (p.family_id is null or p.family_id=private.current_family(private.current_user_id(),p.space_id))
    and (p.repost_of is null or exists (select 1 from public.community_posts original
      where original.id=p.repost_of and original.hidden_at is null and original.deleted_at is null and original.space_id=p.space_id
        and (original.family_id is null or original.family_id=private.current_family(private.current_user_id(),p.space_id))
        and not exists (select 1 from public.community_preferences f where f.space_id=p.space_id
          and f.user_id=private.current_user_id() and f.author_id=original.author_id and f.muted and not original.anonymous)))
    and not exists (select 1 from public.community_preferences f where f.space_id=p.space_id
      and f.user_id=private.current_user_id() and f.author_id=p.author_id and f.muted and not p.anonymous),false)
$function$;
