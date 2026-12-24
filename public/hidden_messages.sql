-- public.hidden_messages(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222470000_hide_messages.sql
--   20270222480000_hide_last_day.sql

CREATE OR REPLACE FUNCTION public.hidden_messages(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid := private.current_user_id();
begin
  if not private.has_role(p_space,'{owner,admin,moderator}') then raise exception 'moderator_required' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('what',x.what,'id',x.id,'body',x.body,'author',case when x.anonymous then null else coalesce(a.first_name,'Member') end,'anonymous',x.anonymous,
      'family',(select name from public.buddy_families where id=x.family_id and x.what='family'),'hidden_at',x.hidden_at,
      'can_show',x.author_id<>u or exists (select 1 from public.audit_log l where l.target_id=x.id and l.action=x.name||'_hidden' and l.actor_id=u and l.created_at>=x.hidden_at))
      order by x.hidden_at desc,x.id)
    from (
      select * from (
        select 'post' as what,'community.post' as name,p.id,p.body,p.author_id,p.anonymous,p.family_id,p.hidden_at,
          exists (select 1 from public.community_reports q where q.post_id=p.id) as reported from public.community_posts p where p.space_id=p_space
        union all
        select 'comment','community.comment',r.id,r.body,r.author_id,p.anonymous and p.author_id=r.author_id,p.family_id,r.hidden_at,
          exists (select 1 from public.community_reports q where q.post_id=p.id)
          from public.community_replies r join public.community_posts p on p.id=r.post_id where p.space_id=p_space
        union all
        select 'family','family.message',m.id,m.body,m.author_id,false,m.family_id,m.hidden_at,
          exists (select 1 from public.family_reports q where q.message_id=m.id) from public.family_posts m where m.space_id=p_space
      ) every_one
      where hidden_at>now()-interval '30 days' and private.may_hide(p_space,family_id,reported)
      order by exists (select 1 from public.audit_log l where l.target_id=every_one.id and l.created_at=every_one.hidden_at and l.details ? 'set'),
        hidden_at desc,id limit 50
    ) x join public.profiles a on a.id=x.author_id),'[]'::jsonb);
end $function$;
