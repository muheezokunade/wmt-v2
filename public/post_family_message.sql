-- public.post_family_message(p_space uuid, p_body text, p_id uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261223090000_family_thread.sql
--   20270222620000_own_ids.sql

CREATE OR REPLACE FUNCTION public.post_family_message(p_space uuid, p_body text, p_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_family uuid;
  v_id uuid := coalesce(p_id, gen_random_uuid());
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  v_family := private.current_family(v_user, p_space);
  if v_family is null then raise exception 'no_family' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p_body, ''))) = 0 then raise exception 'empty' using errcode = 'P0001'; end if;
  -- Before the insert, so a message that already went never meets the hourly limit.
  perform pg_advisory_xact_lock(hashtextextended('family_post:' || v_id::text, 0));
  if exists (select 1 from public.family_posts where id = v_id and author_id = v_user and family_id = v_family) then return v_id; end if;
  insert into public.family_posts (id, space_id, family_id, author_id, kind, body)
  values (v_id, p_space, v_family, v_user, 'text', left(btrim(p_body), 1000));
  return v_id;
end;
$function$;
