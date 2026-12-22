-- public.moderate_community_post(p_post uuid, p_hide boolean)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270127092000_community_feed.sql

CREATE OR REPLACE FUNCTION public.moderate_community_post(p_post uuid, p_hide boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s uuid;
begin
  select space_id into s from public.community_posts where id=p_post for update;
  if s is null or not private.has_role(s,'{owner,admin,moderator}') then raise exception 'moderator_required' using errcode='42501'; end if;
  if p_hide then update public.community_posts set hidden_at=coalesce(hidden_at,now()) where id=p_post; end if;
  update public.community_reports set reviewed_at=now() where post_id=p_post and reviewed_at is null;
  insert into public.audit_log(space_id,actor_id,action,target_table,target_id)
  values(s,private.current_user_id(),case when p_hide then 'community.post_hidden' else 'community.report_reviewed' end,'community_posts',p_post);
end $function$;
