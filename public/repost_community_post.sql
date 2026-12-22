-- public.repost_community_post(p_post uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270127092000_community_feed.sql

CREATE OR REPLACE FUNCTION public.repost_community_post(p_post uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p public.community_posts := private.require_community_post(p_post);
begin
  if p.kind<>'rant' or p.repost_of is not null then raise exception 'repost_unavailable' using errcode='22023'; end if;
  insert into public.community_posts (id,space_id,author_id,kind,body,family_id,anonymous,repost_of)
  values (gen_random_uuid(),p.space_id,private.current_user_id(),p.kind,p.body,p.family_id,false,p.id)
  on conflict (author_id,repost_of) do nothing;
end $function$;
