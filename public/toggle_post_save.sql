-- public.toggle_post_save(p_post uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221840000_post_saves.sql

CREATE OR REPLACE FUNCTION public.toggle_post_save(p_post uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_post public.community_posts;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  select * into v_post from public.community_posts where id = p_post;
  if not found or not private.visible_community_post(v_post) then
    raise exception 'post_not_found' using errcode = 'P0002';
  end if;
  delete from public.post_saves where user_id = v_user and post_id = p_post;
  if found then return false; end if;
  insert into public.post_saves (user_id, post_id) values (v_user, p_post);
  return true;
end
$function$;
