-- public.show_recent_posts(p_space uuid, p_user uuid, p_set uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222480000_hide_last_day.sql

CREATE OR REPLACE FUNCTION public.show_recent_posts(p_space uuid, p_user uuid, p_set uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid := private.current_user_id(); v_ids uuid[]; v_at timestamptz;
begin
  if not private.has_role(p_space,'{owner,admin}') then raise exception 'not_allowed' using errcode='42501'; end if;
  -- As for one post: nobody brings back their own.
  if p_user=u then raise exception 'yourself' using errcode='42501'; end if;
  -- One press has one time, so what still has that time was not touched since.
  select array_agg(target_id),max(created_at) into v_ids,v_at from public.audit_log
    where space_id=p_space and action in ('community.post_hidden','community.comment_hidden') and details->>'set'=p_set::text;
  -- The reports that hiding them settled wait again.
  update public.community_reports r set reviewed_at=null from public.community_posts p
    where p.id=any(v_ids) and p.space_id=p_space and p.author_id=p_user and p.hidden_at=v_at and r.post_id=p.id and r.reviewed_at=v_at;
  with back as (
    update public.community_posts set hidden_at=null where id=any(v_ids) and space_id=p_space and author_id=p_user and hidden_at=v_at returning id
  ) insert into public.audit_log(space_id,actor_id,action,target_table,target_id,details)
    select p_space,u,'community.post_shown','community_posts',id,jsonb_build_object('set',p_set) from back;
  with back as (
    update public.community_replies set hidden_at=null where id=any(v_ids) and author_id=p_user and hidden_at=v_at returning id
  ) insert into public.audit_log(space_id,actor_id,action,target_table,target_id,details)
    select p_space,u,'community.comment_shown','community_replies',id,jsonb_build_object('set',p_set) from back;
end $function$;
