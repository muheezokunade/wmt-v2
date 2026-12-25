-- public.delete_my_community_post(p_post uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222810000_delete_my_post.sql

CREATE OR REPLACE FUNCTION public.delete_my_community_post(p_post uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  p public.community_posts;
  v_reported boolean;
begin
  select * into p from public.community_posts where id = p_post and deleted_at is null for update;
  -- One answer for a post that isn't there, one in another group, and someone else's (named or not).
  if p.id is null or v_user is null or p.author_id is distinct from v_user or not private.is_member(p.space_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- An open report on it, or on a repost of it (deleting it would take the repost and its report too).
  v_reported := exists (select 1 from public.community_reports r join public.community_posts x on x.id = r.post_id
                         where (x.id = p.id or x.repost_of = p.id) and r.reviewed_at is null);
  -- The log never carries the person, named or not: a named-only actor would give the unnamed ones away.
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p.space_id, null, 'community_post.deleted_by_author', 'community_posts', p.id,
          jsonb_build_object('kind', p.kind, 'reported', v_reported));
  if v_reported then
    -- Waiting for a decision: gone from every place now, kept for the review.
    update public.community_posts set deleted_at = now() where id = p.id;
    delete from public.notifications
     where space_id = p.space_id and url in ('/community/post/' || p.id, '/community/post/' || p.id || '/');
    delete from public.post_saves where post_id = p.id;
    return 'kept_for_review';
  end if;
  perform private.finish_post_deletion(p.id);
  return 'deleted';
end;
$function$;
