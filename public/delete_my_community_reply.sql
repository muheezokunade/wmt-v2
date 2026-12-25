-- public.delete_my_community_reply(p_reply uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222810000_delete_my_post.sql

CREATE OR REPLACE FUNCTION public.delete_my_community_reply(p_reply uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  r public.community_replies;
  v_space uuid;
begin
  select * into r from public.community_replies where id = p_reply for update;
  select space_id into v_space from public.community_posts where id = r.post_id;
  if r.id is null or v_user is null or r.author_id is distinct from v_user or v_space is null or not private.is_member(v_space) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- Replies to it move up to where it was: nobody else's words go with it.
  update public.community_replies set parent_id = r.parent_id where post_id = r.post_id and parent_id = r.id;
  delete from public.community_replies where id = r.id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_space, null, 'community_reply.deleted_by_author', 'community_replies', r.id, jsonb_build_object('post_id', r.post_id));
  return 'deleted';
end;
$function$;
