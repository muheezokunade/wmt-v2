-- public.add_community_post_images(p_post uuid, p_files uuid[])
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270220111000_posts_four_images.sql

CREATE OR REPLACE FUNCTION public.add_community_post_images(p_post uuid, p_files uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  p public.community_posts;
begin
  select * into p from public.community_posts where id = p_post for update;
  if p.id is null or p.author_id is distinct from private.current_user_id() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p.created_at < now() - interval '10 minutes' then raise exception 'too_late' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.files f where f.id = p.file_id and f.kind = 'post_image') then
    raise exception 'not_a_photo_post' using errcode = 'P0001';
  end if;
  if cardinality(p.extra_file_ids) + coalesce(cardinality(p_files), 0) > 3 then raise exception 'four_at_most' using errcode = 'P0001'; end if;
  if exists (select 1 from unnest(p_files) as x(file_id)
              where not exists (select 1 from public.files f where f.id = x.file_id and f.owner_id = p.author_id
                                  and f.space_id = p.space_id and f.kind = 'post_image')
                 or x.file_id = p.file_id or x.file_id = any (p.extra_file_ids)) then
    raise exception 'wrong_file' using errcode = 'P0001';
  end if;
  update public.community_posts set extra_file_ids = extra_file_ids || p_files where id = p_post;
end;
$function$;
