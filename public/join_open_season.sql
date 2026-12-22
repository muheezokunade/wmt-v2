-- public.join_open_season(p_season text, p_friend text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222160000_join_direct.sql

CREATE OR REPLACE FUNCTION public.join_open_season(p_season text, p_friend text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_space uuid;
  v_email text;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if exists (select 1 from public.profiles where id = v_user and deletion_requested_at is not null) then
    raise exception 'deletion_requested' using errcode = 'P0001';
  end if;
  -- The same rule as season_open and register_website_season: exactly one active group has the season open.
  select case when count(*) = 1 then min(sp.id::text)::uuid end into v_space
    from public.spaces sp join public.space_settings ss on ss.space_id = sp.id
   where sp.status = 'active' and p_season = any (ss.open_seasons);
  if v_space is null then raise exception 'season_unavailable' using errcode = '22023'; end if;

  -- Her place on the Join page, for the email she signed in with: it holds the WhatsApp number her family uses.
  select lower(btrim(email)) into v_email from auth.users where id = v_user;
  perform private.join_membership(v_space, v_user, 'member',
    jsonb_build_object('via', 'season', 'season', p_season), p_friend,
    case when not exists (select 1 from public.website_registrations r
                           where r.space_id = v_space and r.season = p_season and r.email = v_email) then 'place_needed' end);
  return v_space;
end;
$function$;
