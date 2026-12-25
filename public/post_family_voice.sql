-- public.post_family_voice(p_space uuid, p_file uuid, p_body text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270112090000_family_voice.sql
--   20270222620000_own_ids.sql

CREATE OR REPLACE FUNCTION public.post_family_voice(p_space uuid, p_file uuid, p_body text DEFAULT ''::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_family uuid;
  v_id uuid;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  v_family := private.current_family(v_user, p_space);
  if v_family is null then raise exception 'no_family' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.files where id = p_file and owner_id = v_user and space_id = p_space
                  and kind = 'post_voice_note') then
    raise exception 'wrong_file' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('family_voice:' || p_file::text, 0));
  select id into v_id from public.family_posts where voice_file_id = p_file and author_id = v_user and family_id = v_family limit 1;
  if v_id is not null then return v_id; end if;
  insert into public.family_posts (space_id, family_id, author_id, kind, body, voice_file_id)
  values (p_space, v_family, v_user, 'text', left(btrim(coalesce(p_body, '')), 1000), p_file)
  returning id into v_id;
  return v_id;
end;
$function$;
