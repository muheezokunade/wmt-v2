-- public.community_review_queue(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270127092000_community_feed.sql
--   20270220111000_posts_four_images.sql
--   20270222470000_hide_messages.sql

CREATE OR REPLACE FUNCTION public.community_review_queue(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.has_role(p_space,'{owner,admin,moderator}') then raise exception 'moderator_required' using errcode='42501'; end if;
  return coalesce((with waiting as (
    -- What still waits, and for each report whether it is that person's latest, second latest and so on.
    select w.*,row_number() over (partition by w.reporter_id order by w.reported_at desc,w.id) as turn from (
      select 'post' as what,r.post_id as id,r.reporter_id,r.reason,r.reported_at
        from public.community_reports r join public.community_posts p on p.id=r.post_id
        where p.space_id=p_space and p.hidden_at is null and r.reviewed_at is null
      union all
      select 'family',r.message_id,r.reporter_id,r.reason,r.reported_at
        from public.family_reports r join public.family_posts m on m.id=r.message_id
        where m.space_id=p_space and m.hidden_at is null and r.reviewed_at is null
    ) w
  ) select jsonb_agg(to_jsonb(q) - 'turn' order by turn,newest desc) from (
    select 'post' as what,p.id,p.body,coalesce(a.first_name,'Member') as author,p.author_id,p.anonymous,
      (select f.kind from public.community_posts original join public.files f on f.id=original.file_id
        where original.id=coalesce(p.repost_of,p.id)) as attachment,
      (select case when f.kind = 'post_image' then 1 + cardinality(original.extra_file_ids) else 0 end
         from public.community_posts original join public.files f on f.id=original.file_id
        where original.id=coalesce(p.repost_of,p.id)) as images,
      array_agg(r.reason order by r.reported_at desc) as reasons,max(r.reported_at) as newest,
      null::text as family,null::uuid as voice,null::integer as seconds,min(r.turn) as turn
    from public.community_posts p join waiting r on r.what='post' and r.id=p.id
    join public.profiles a on a.id=p.author_id
    group by p.id,a.first_name
    union all
    select 'family',m.id,m.body,coalesce(a.first_name,'Member'),m.author_id,false,null,0,
      array_agg(r.reason order by r.reported_at desc),max(r.reported_at),f.name,m.voice_file_id,v.duration_seconds,min(r.turn)
    from public.family_posts m join waiting r on r.what='family' and r.id=m.id
    join public.profiles a on a.id=m.author_id join public.buddy_families f on f.id=m.family_id
    left join public.files v on v.id=m.voice_file_id
    group by m.id,a.first_name,f.name,v.duration_seconds
    order by turn,newest desc limit 50
  ) q),'[]'::jsonb);
end $function$;
