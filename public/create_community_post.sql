-- public.create_community_post(p_space uuid, p_id uuid, p_kind text, p_body text, p_anonymous boolean, p_family boolean, p_file uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270127092000_community_feed.sql

CREATE OR REPLACE FUNCTION public.create_community_post(p_space uuid, p_id uuid, p_kind text, p_body text, p_anonymous boolean, p_family boolean, p_file uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid := private.current_user_id(); f uuid;
begin
  if not private.community_allowed(p_space) or (p_kind='announcement' and not private.has_role(p_space,'{owner,admin,moderator}')) then
    raise exception 'community_unavailable' using errcode='42501';
  end if;
  if p_family then
    f := private.current_family(u,p_space);
    if f is null then raise exception 'family_unavailable' using errcode='22023'; end if;
  end if;
  if p_file is not null and not exists (
    select 1 from public.files where id=p_file and space_id=p_space and owner_id=u
      and kind in ('community_voice_note','post_image')
  ) then raise exception 'attachment_unavailable' using errcode='42501'; end if;
  insert into public.community_posts(id,space_id,author_id,kind,body,family_id,anonymous,file_id)
  values (p_id,p_space,u,p_kind,btrim(p_body),f,p_anonymous,p_file) on conflict(id) do nothing;
end $function$;
