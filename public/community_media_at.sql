-- public.community_media_at(p_post uuid, p_index integer)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270220111000_posts_four_images.sql

CREATE OR REPLACE FUNCTION public.community_media_at(p_post uuid, p_index integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;
