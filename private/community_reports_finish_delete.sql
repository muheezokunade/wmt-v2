-- private.community_reports_finish_delete()
-- Can run it: only other database functions
-- Trigger: community_reports_finish_delete on community_reports
-- Migrations that create or patch it:
--   20270222810000_delete_my_post.sql

CREATE OR REPLACE FUNCTION private.community_reports_finish_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_post uuid;
begin
  if new.reviewed_at is null or old.reviewed_at is not null then return null; end if;
  -- The deleted post: the reported one itself, or the original of a reported repost.
  select coalesce(case when x.deleted_at is not null then x.id end, case when o.deleted_at is not null then o.id end) into v_post
    from public.community_posts x left join public.community_posts o on o.id = x.repost_of
   where x.id = new.post_id;
  if v_post is not null and not exists (
       select 1 from public.community_reports r join public.community_posts x on x.id = r.post_id
        where (x.id = v_post or x.repost_of = v_post) and r.reviewed_at is null) then
    perform private.finish_post_deletion(v_post);
  end if;
  return null;
end;
$function$;
