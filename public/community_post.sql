-- public.community_post(p_post uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270127092000_community_feed.sql
--   20270222470000_hide_messages.sql

CREATE OR REPLACE FUNCTION public.community_post(p_post uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p public.community_posts := private.require_community_post(p_post); u uuid := private.current_user_id();
begin
  return jsonb_build_object('post',private.community_post_card(p),'replies',coalesce((
    -- A hidden comment that someone replied to keeps its place, with no name or words, so the reply still makes sense.
    select jsonb_agg(jsonb_build_object('id',r.id,'parent_id',r.parent_id,'hidden',r.hidden_at is not null,'me',r.author_id=u,'author',
      case when r.hidden_at is not null and r.author_id<>u then null
           when p.anonymous and p.author_id=r.author_id then 'Anonymous' else coalesce(a.first_name,'Member') end,
      'body',case when r.hidden_at is null or r.author_id=u then r.body end) order by r.created_at,r.id)
    from (select * from public.community_replies c where c.post_id=p.id
            and (c.hidden_at is null or c.author_id=u or exists (select 1 from public.community_replies k where k.parent_id=c.id and k.hidden_at is null))
           order by created_at desc,id limit 100) r
    join public.profiles a on a.id=r.author_id),'[]'::jsonb));
end $function$;
