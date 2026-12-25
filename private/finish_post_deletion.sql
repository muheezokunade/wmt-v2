-- private.finish_post_deletion(p_post uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222810000_delete_my_post.sql

CREATE OR REPLACE FUNCTION private.finish_post_deletion(p_post uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  p public.community_posts;
begin
  select * into p from public.community_posts where id = p_post for update;
  if p.id is null then return; end if;
  -- Photos and the voice note, the post's and its reposts' (a repost has no files of its own today), into the file queue.
  update public.files set removed_at = coalesce(removed_at, now()), starred = false, retention_until = now()
   where id = p.file_id or id = any (coalesce(p.extra_file_ids, '{}'));
  -- The notifications that open it, for everyone.
  delete from public.notifications
   where space_id = p.space_id and url in ('/community/post/' || p.id, '/community/post/' || p.id || '/');
  delete from public.notifications n
   using public.community_posts r
   where r.repost_of = p.id and n.space_id = p.space_id and n.url = '/community/post/' || r.id;
  -- Reposts that go with it are logged too (no person), so a moderator's Undo on one says its author deleted it.
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  select p.space_id, null, 'community_post.deleted_with_original', 'community_posts', r.id, '{}'::jsonb
    from public.community_posts r where r.repost_of = p.id;
  -- Comments, likes, saves, reports and reposts go with it (ON DELETE CASCADE).
  delete from public.community_posts where id = p.id;
end;
$function$;
