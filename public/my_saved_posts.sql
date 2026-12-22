-- public.my_saved_posts(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221840000_post_saves.sql

CREATE OR REPLACE FUNCTION public.my_saved_posts(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.community_allowed(p_space) then raise exception 'community_unavailable' using errcode='42501'; end if;
  return coalesce((
    select jsonb_agg(private.community_post_card(p) order by s.created_at desc, p.id)
      from (select * from public.post_saves where user_id = private.current_user_id() order by created_at desc limit 50) s
      join public.community_posts p on p.id = s.post_id
     where p.space_id = p_space and private.visible_community_post(p)), '[]'::jsonb);
end
$function$;
