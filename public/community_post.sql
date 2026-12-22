-- public.community_post(p_post uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270127092000_community_feed.sql

CREATE OR REPLACE FUNCTION public.community_post(p_post uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p public.community_posts := private.require_community_post(p_post);
begin
  return jsonb_build_object('post',private.community_post_card(p),'replies',coalesce((
    select jsonb_agg(jsonb_build_object('id',r.id,'parent_id',r.parent_id,'author',
      case when p.anonymous and p.author_id=r.author_id then 'Anonymous' else coalesce(u.first_name,'Member') end,
      'body',r.body) order by r.created_at,r.id)
    from (select * from public.community_replies where post_id=p.id order by created_at desc,id limit 100) r
    join public.profiles u on u.id=r.author_id),'[]'::jsonb));
end $function$;
