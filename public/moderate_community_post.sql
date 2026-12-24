-- public.moderate_community_post(p_post uuid, p_hide boolean)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270127092000_community_feed.sql
--   20270222470000_hide_messages.sql

CREATE OR REPLACE FUNCTION public.moderate_community_post(p_post uuid, p_hide boolean)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select public.moderate_message('post',p_post,case when p_hide then 'hide' else 'keep' end)
$function$;
