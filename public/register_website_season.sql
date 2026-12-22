-- public.register_website_season(p_season text, p_name text, p_email text, p_whatsapp text, p_focus text[], p_friend text)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270127091000_website_registration.sql
--   20270221115000_f12_wmt_assumptions.sql
--   20270221820000_invite_1_friend_invites.sql

CREATE OR REPLACE FUNCTION public.register_website_season(p_season text, p_name text, p_email text, p_whatsapp text, p_focus text[], p_friend text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_space uuid;
  v_email text := lower(btrim(p_email));
  v_name text := btrim(p_name);
  v_friend text := upper(btrim(coalesce(p_friend, '')));
begin
  select case when count(*) = 1 then min(sp.id::text)::uuid end into v_space
    from public.spaces sp join public.space_settings ss on ss.space_id = sp.id
   where sp.status = 'active' and p_season = any (ss.open_seasons);
  if v_space is null then
    raise exception 'season_unavailable' using errcode = '22023';
  end if;
  if v_name is null or length(v_name) not between 1 and 80
    or v_email is null or length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    or p_whatsapp is null or p_whatsapp !~ '^\+[1-9][0-9]{7,14}$'
    or coalesce(cardinality(p_focus),0) not between 1 and 10
    or array_ndims(p_focus) is distinct from 1
    or exists (select 1 from unnest(p_focus) v where v is null or v not in ('Pray on time','Qur’an','Fitness','Study','Career','Business','Finances','Family','Sleep','Character'))
    or (select count(distinct v) from unnest(p_focus) v) <> cardinality(p_focus)
  then raise exception 'invalid_registration' using errcode = '22023';
  end if;
  -- INVITE-1: a friend's code is kept only if it's a real code in that Space; anything else is dropped quietly.
  if v_friend !~ '^[A-HJ-NP-Z2-9]{8}$' or not exists (select 1 from public.friend_codes c where c.space_id = v_space and c.code = v_friend) then
    v_friend := null;
  end if;
  -- Public submitters get the same response whether or not an email has already registered.
  insert into public.website_registrations (space_id,season,first_name,email,whatsapp,focus,friend_code)
  values (v_space,p_season,v_name,v_email,p_whatsapp,p_focus,v_friend)
  on conflict (space_id,season,email) do nothing;
end $function$;
