-- private.flood(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222480000_hide_last_day.sql

CREATE OR REPLACE FUNCTION private.flood(p_space uuid, p_user uuid)
 RETURNS bigint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case when n>=10 then n else 0 end from (select
    (select count(*) from public.community_posts where space_id=p_space and author_id=p_user and hidden_at is null and created_at>now()-interval '24 hours')
    +(select count(*) from public.community_replies r join public.community_posts p on p.id=r.post_id
      where p.space_id=p_space and r.author_id=p_user and r.hidden_at is null and r.created_at>now()-interval '24 hours') as n) x
$function$;
