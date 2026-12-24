-- public.hide_recent_posts(p_space uuid, p_user uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222480000_hide_last_day.sql

CREATE OR REPLACE FUNCTION public.hide_recent_posts(p_space uuid, p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid := private.current_user_id(); v_set uuid := gen_random_uuid();
begin
  if not private.has_role(p_space,'{owner,admin}') then raise exception 'not_allowed' using errcode='42501'; end if;
  if p_user=u then raise exception 'yourself' using errcode='42501'; end if;
  if private.flood(p_space,p_user)=0 then raise exception 'too_few' using errcode='22023'; end if;
  with gone as (
    update public.community_posts set hidden_at=now()
      where space_id=p_space and author_id=p_user and hidden_at is null and created_at>now()-interval '24 hours' returning id
  ), settled as (
    update public.community_reports r set reviewed_at=now() from gone where r.post_id=gone.id and r.reviewed_at is null
  ) insert into public.audit_log(space_id,actor_id,action,target_table,target_id,details)
    select p_space,u,'community.post_hidden','community_posts',id,jsonb_build_object('set',v_set) from gone;
  with gone as (
    update public.community_replies r set hidden_at=now() from public.community_posts p
      where p.id=r.post_id and p.space_id=p_space and r.author_id=p_user and r.hidden_at is null and r.created_at>now()-interval '24 hours' returning r.id
  ) insert into public.audit_log(space_id,actor_id,action,target_table,target_id,details)
    select p_space,u,'community.comment_hidden','community_replies',id,jsonb_build_object('set',v_set) from gone;
end $function$;
