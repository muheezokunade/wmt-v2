-- public.report_community_post(p_post uuid, p_reason text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270127092000_community_feed.sql

CREATE OR REPLACE FUNCTION public.report_community_post(p_post uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p public.community_posts := private.require_community_post(p_post);
begin
  insert into public.community_reports(post_id,reporter_id,reason)
  values (p.id,private.current_user_id(),btrim(p_reason)) on conflict do nothing;
end $function$;
