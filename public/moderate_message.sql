-- public.moderate_message(p_what text, p_id uuid, p_do text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222470000_hide_messages.sql
--   20270222810000_delete_my_post.sql

CREATE OR REPLACE FUNCTION public.moderate_message(p_what text, p_id uuid, p_do text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  u uuid := private.current_user_id();
  s uuid; f uuid; a uuid; h timestamptz; reported boolean; v_table text; v_name text;
begin
  if p_what is null or p_what not in ('post','comment','family') or p_do is null or p_do not in ('hide','show','keep') then
    raise exception 'invalid_action' using errcode='22023';
  end if;
  if p_what='post' then
    select space_id,family_id,author_id,hidden_at into s,f,a,h from public.community_posts where id=p_id for update;
    reported := exists (select 1 from public.community_reports where post_id=p_id);
    v_table := 'community_posts'; v_name := 'community.post';
  elsif p_what='comment' then
    select p.space_id,p.family_id,r.author_id,r.hidden_at,exists (select 1 from public.community_reports q where q.post_id=p.id)
      into s,f,a,h,reported from public.community_replies r join public.community_posts p on p.id=r.post_id where r.id=p_id for update of r;
    v_table := 'community_replies'; v_name := 'community.comment';
  else
    select space_id,family_id,author_id,hidden_at into s,f,a,h from public.family_posts where id=p_id and kind='text' for update;
    reported := exists (select 1 from public.family_reports where message_id=p_id);
    v_table := 'family_posts'; v_name := 'family.message';
  end if;
  if s is null and p_what in ('post', 'comment') and exists (select 1 from public.audit_log l where l.target_id = p_id
       and l.action in ('community_post.deleted_by_author', 'community_post.deleted_with_original', 'community_reply.deleted_by_author')) then
    raise exception 'deleted_by_author' using errcode = 'P0002';
  end if;
  if s is null or not private.may_hide(s,f,reported) then raise exception 'moderator_required' using errcode='42501'; end if;

  -- Nor does anyone settle a report about their own.
  if p_do='keep' and a=u then raise exception 'own_message' using errcode='42501'; end if;

  if p_do='show' then
    if h is null then return; end if;
    -- Somebody whose own message was hidden can't bring it back, unless they hid it themselves.
    if a=u and not exists (select 1 from public.audit_log where target_id=p_id and action=v_name||'_hidden' and actor_id=u and created_at>=h) then
      raise exception 'own_message' using errcode='42501';
    end if;
    -- The reports that hiding it settled wait again.
    if p_what='post' then update public.community_reports set reviewed_at=null where post_id=p_id and reviewed_at=h;
    elsif p_what='family' then update public.family_reports set reviewed_at=null where message_id=p_id and reviewed_at=h; end if;
    execute format('update public.%I set hidden_at=null where id=$1',v_table) using p_id;
  else
    if p_do='hide' then
      if h is not null then return; end if;
      execute format('update public.%I set hidden_at=now() where id=$1',v_table) using p_id;
    end if;
    if p_what='post' then update public.community_reports set reviewed_at=now() where post_id=p_id and reviewed_at is null;
    elsif p_what='family' then update public.family_reports set reviewed_at=now() where message_id=p_id and reviewed_at is null; end if;
  end if;
  insert into public.audit_log(space_id,actor_id,action,target_table,target_id)
  values (s,u,case p_do when 'hide' then v_name||'_hidden' when 'show' then v_name||'_shown' else split_part(v_name,'.',1)||'.report_reviewed' end,v_table,p_id);
end $function$;
