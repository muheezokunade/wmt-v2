-- public.community_feed(p_space uuid, p_kind text, p_page integer, p_session uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270127092000_community_feed.sql
--   20270221840000_post_saves.sql

CREATE OR REPLACE FUNCTION public.community_feed(p_space uuid, p_kind text, p_page integer, p_session uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
