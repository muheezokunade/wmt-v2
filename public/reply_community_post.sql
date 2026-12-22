-- public.reply_community_post(p_post uuid, p_id uuid, p_parent uuid, p_body text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270127092000_community_feed.sql

CREATE OR REPLACE FUNCTION public.reply_community_post(p_post uuid, p_id uuid, p_parent uuid, p_body text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p public.community_posts := private.require_community_post(p_post);
begin
  insert into public.community_replies(id,post_id,author_id,parent_id,body)
  values(p_id,p.id,private.current_user_id(),p_parent,btrim(p_body)) on conflict(id) do nothing;
end $function$;
