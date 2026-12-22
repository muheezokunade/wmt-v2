-- private.require_community_post(p_post uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270127092000_community_feed.sql

CREATE OR REPLACE FUNCTION private.require_community_post(p_post uuid)
 RETURNS community_posts
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p public.community_posts;
begin
  select * into p from public.community_posts where id=p_post and private.visible_community_post(community_posts);
  if not found then raise exception 'post_unavailable' using errcode='42501'; end if;
  return p;
end $function$;
