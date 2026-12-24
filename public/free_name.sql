-- public.free_name(p_name text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222490000_free_name.sql

CREATE OR REPLACE FUNCTION public.free_name(p_name text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_me uuid := private.current_user_id();
  v_name text := regexp_replace(btrim(left(p_name, 40)), '\s+', ' ', 'g');
  v_taken text[];
  v_try text;
begin
  if v_me is null then raise exception 'not signed in' using errcode = '42501'; end if;
  -- No name given: the one they saved their place with, which joining leaves out if somebody has it already (350000).
  if p_name is null then
    select btrim(left(btrim(r.first_name), 40)) into v_name
      from public.website_registrations r
      join auth.users u on r.email = lower(btrim(u.email)) and u.email_confirmed_at is not null
     where u.id = v_me and btrim(r.first_name) <> ''
     order by r.created_at desc limit 1;
  end if;
  if private.name_key(v_name) is null then return null; end if;

  select coalesce(array_agg(private.name_key(p.first_name)), '{}') into v_taken from public.profiles p where p.id <> v_me and p.first_name is not null;
  if private.name_key(v_name) <> all (v_taken) then return jsonb_build_object('name', v_name, 'free', v_name); end if;
  for n in 2..999 loop
    v_try := btrim(left(v_name, 39 - length(n::text))) || ' ' || n;
    if private.name_key(v_try) <> all (v_taken) then return jsonb_build_object('name', v_name, 'free', v_try); end if;
  end loop;
  return jsonb_build_object('name', v_name, 'free', null);
end
$function$;
