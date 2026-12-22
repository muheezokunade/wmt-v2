-- public.community_review_queue(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270127092000_community_feed.sql
--   20270220111000_posts_four_images.sql

CREATE OR REPLACE FUNCTION public.community_review_queue(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.has_role(p_space,'{owner,admin,moderator}') then raise exception 'moderator_required' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(q) order by newest desc) from (
    select p.id,p.body,coalesce(a.first_name,'Member') as author,p.author_id,p.anonymous,
      (select f.kind from public.community_posts original join public.files f on f.id=original.file_id
        where original.id=coalesce(p.repost_of,p.id)) as attachment,
      (select case when f.kind = 'post_image' then 1 + cardinality(original.extra_file_ids) else 0 end
         from public.community_posts original join public.files f on f.id=original.file_id
        where original.id=coalesce(p.repost_of,p.id)) as images,
      array_agg(r.reason order by r.reported_at desc) as reasons,max(r.reported_at) as newest
    from public.community_posts p join public.community_reports r on r.post_id=p.id
    join public.profiles a on a.id=p.author_id
    where p.space_id=p_space and p.hidden_at is null and r.reviewed_at is null
    group by p.id,a.first_name order by max(r.reported_at) desc limit 50
  ) q),'[]'::jsonb);
end $function$;
