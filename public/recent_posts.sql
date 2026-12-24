-- public.recent_posts(p_space uuid, p_user uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222480000_hide_last_day.sql

CREATE OR REPLACE FUNCTION public.recent_posts(p_space uuid, p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.has_role(p_space,'{owner,admin}') then raise exception 'not_allowed' using errcode='42501'; end if;
  return jsonb_build_object('total',private.flood(p_space,p_user),
    'sets',coalesce((select jsonb_agg(to_jsonb(x) order by hidden_at desc,id) from (
      select l.details->>'set' as id,l.created_at as hidden_at,count(p.id)+count(r.id) as total
      from public.audit_log l
      left join public.community_posts p on l.target_table='community_posts' and p.id=l.target_id and p.author_id=p_user and p.hidden_at=l.created_at
      left join public.community_replies r on l.target_table='community_replies' and r.id=l.target_id and r.author_id=p_user and r.hidden_at=l.created_at
      where l.space_id=p_space and l.created_at>now()-interval '30 days' and l.details ? 'set'
        and l.action in ('community.post_hidden','community.comment_hidden') and (p.id is not null or r.id is not null)
      group by 1,2) x),'[]'::jsonb));
end $function$;
